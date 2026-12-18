// SPDX-License-Identifier: GPL-2.0-or-later
#include "typed-drawing.h"
#include <algorithm>
#include <cctype>
namespace {
using Hash=std::uint32_t;
// Restrict replay to closed, source-owned dictionary/XRECORD subtrees.
// No guessing of proxy/raw references or reference-bearing data values.
bool common(const DRW_TableEntry& o){return o.handle>=0x30&&o.xDictHandle==0&&(o.reactorHandles.empty()||(o.reactorHandles.size()==1&&o.reactorHandles.front()==o.parentHandle))&&o.extData.empty()&&o.appData.empty()&&!o.hasDataStorageBinaryData();}
bool scalarData(const DRW_XRecord& x){
  if(!common(x)||x.m_rawDataValid||!x.m_handleValues.empty())return false;
  const auto valid=[](const DRW_Variant& v){const int c=v.code();return !(c==5||c==105||(c>=320&&c<=369)||(c>=390&&c<=399)||c==480||c==481||c==1005)&&v.type()!=DRW_Variant::INVALID;};
  return std::all_of(x.m_dataEntries.begin(),x.m_dataEntries.end(),valid)&&std::all_of(x.m_values.begin(),x.m_values.end(),valid);
}
void remapRootOwner(DRW_TableEntry& object,Hash root){
  if(object.parentHandle!=root)return;
  object.parentHandle=DRW::DwgNamedObjectsDictionaryHandle;
  for(auto& ref:object.reactorHandles)if(ref==root)ref=object.parentHandle;
}
std::string key(std::string s){for(auto& c:s)c=static_cast<char>(std::toupper(static_cast<unsigned char>(c)));return s;}
}
bool TypedDrawing::prepareObjectClosure(){
  std::map<Hash,DRW_Dictionary*> ds;std::map<Hash,DRW_XRecord*> xs;std::map<Hash,DRW_UnderlayDefinition*> us;std::set<Hash> duplicate,entityHandles;
  for(auto& e:entities)if(e.sourceHandle)entityHandles.insert(e.sourceHandle);
  for(auto& d:dictionaries){if(!d.handle||!ds.emplace(d.handle,&d).second)duplicate.insert(d.handle);}
  for(auto& x:xrecords){if(!x.handle||ds.count(x.handle)||!xs.emplace(x.handle,&x).second)duplicate.insert(x.handle);}
  for(auto& u:underlayDefinitions)if(!u.handle||ds.count(u.handle)||xs.count(u.handle)||!us.emplace(u.handle,&u).second)duplicate.insert(u.handle);
  DRW_Dictionary* root=nullptr;for(auto& d:dictionaries)if(!d.parentHandle){if(root){root=nullptr;break;}root=&d;}
  if(!root||duplicate.count(root->handle)||!(inputIsDwg?root->hasCompleteDwgEntries():root->hasCompleteDxfEntries())){
    omissions["NAMED_DICTIONARY_ROOT_UNRESOLVED"]++;return true;}
  rootSource=root->handle;mapping[rootSource]=DRW::DwgNamedObjectsDictionaryHandle;
  std::function<bool(Hash,Hash,std::set<Hash>&,unsigned)> visit=[&](Hash h,Hash owner,std::set<Hash>& branch,unsigned depth){
    if(!h)return true; // Explicit null dictionary entry.
    if(depth>128||duplicate.count(h)||entityHandles.count(h)||closedObjects.count(h)||!branch.insert(h).second)return false;
    if(auto i=us.find(h);i!=us.end()){
      const auto& u=*i->second;
      if(u.parentHandle!=owner||u.handle<0x30||u.xDictHandle||!u.extData.empty()||!u.appData.empty()||u.hasDataStorageBinaryData()||u.filename.empty())return false;
      // The definition's persistent reactors may be its own dictionary and
      // exact references to the underlay entities, not arbitrary objects.
      for(auto r:u.reactorHandles){
        if(r==owner)continue;
        const auto matched=std::find_if(entities.begin(),entities.end(),[&](const Entry& e){
          auto* ref=dynamic_cast<DRW_Underlay*>(e.entity.get());
          return e.eligible&&e.sourceHandle==r&&r>=0x30&&ref&&ref->definitionHandle==h&&int(ref->kind)==int(u.kind);
        });
        if(matched==entities.end())return false;
      }
      return targetVersion>=DRW::AC1018;
    }
    if(auto i=xs.find(h);i!=xs.end())return i->second->parentHandle==owner&&scalarData(*i->second);
    auto i=ds.find(h);if(i==ds.end())return false;auto& d=*i->second;
    if(d.parentHandle!=owner||!common(d)||!(inputIsDwg?d.hasCompleteDwgEntries():d.hasCompleteDxfEntries()))return false;
    std::set<std::string> names;for(auto& e:d.m_entries)if(e.m_name.empty()||!names.insert(key(e.m_name)).second||!visit(e.m_handle,h,branch,depth+1))return false;
    return true;
  };
  std::map<std::string,int> rootNames;for(auto& e:root->m_entries)rootNames[key(e.m_name)]++;
  for(auto& e:root->m_entries){std::set<Hash> branch;auto name=key(e.m_name);
    if(name.empty()||name=="ACAD_GROUP"||!e.m_handle||rootNames[name]!=1||!visit(e.m_handle,rootSource,branch,0)){omitted("NOD_CHILD_UNQUALIFIED:"+name);continue;}
    for(auto h:branch)if(!writer->reserveHandle(h))return false;
    closedObjects.insert(branch.begin(),branch.end());rootEntries.push_back(e);
  }
  // PDF clipping data may live in a hard-owned extension dictionary instead
  // of the underlay's geometric fields. Qualify the complete branch before
  // retaining the link. The existing closure rejects opaque XRECORD data.
  if(inputIsDwg&&sourceVersion==targetVersion)for(const auto& e:entities){
    const auto* u=dynamic_cast<const DRW_Underlay*>(e.entity.get());
    if(!e.eligible||e.sourceHandle<0x30||!u||u->kind!=DRW_Underlay::PDF||
       !closedObjects.count(u->definitionHandle)||!u->xDictHandle)continue;
    std::set<Hash> branch;
    if(!ds.count(u->xDictHandle)||!visit(u->xDictHandle,e.sourceHandle,branch,0))continue;
    for(auto h:branch)if(!writer->reserveHandle(h))return false;
    closedObjects.insert(branch.begin(),branch.end());
    underlayExtensions.emplace(e.sourceHandle,u->xDictHandle);
  }
  return true;
}
void TypedDrawing::writeDwgClasses(){
  for(auto& u:underlayDefinitions)if(closedObjects.count(u.handle)&&!writer->registerUnderlayDefinitionObjectClass(&u)){++failures;writer->markDwgWriteFailure();}
  for(auto& e:entities)if(e.eligible)if(auto* u=dynamic_cast<DRW_Underlay*>(e.entity.get()))
    if(closedObjects.count(u->definitionHandle)){
      const auto cls=u->kind==DRW_Underlay::PDF?DRW_Underlay::kDwgClassNumPdf:u->kind==DRW_Underlay::DGN?DRW_Underlay::kDwgClassNumDgn:DRW_Underlay::kDwgClassNumDwf;
      if(!writer->registerUnderlayEntityClass(u->kind)||!writer->registerDwgEntityClassInstance(cls,u->handle)){++failures;writer->markDwgWriteFailure();}
    }
  for(auto& e:rootEntries)if(!writer->registerDwgNamedObjectDictionaryEntry(e.m_name,e.m_handle)){++failures;writer->markDwgWriteFailure();}
}
void TypedDrawing::writeObjects(){
  // Entities and blocks are emitted before objects. If a qualified underlay
  // was skipped, publishing its hard-owned objects would orphan them.
  for(const auto& [owner,dict]:underlayExtensions){
    const auto mapped=mapping.find(owner);
    if(mapped==mapping.end()||mapped->second!=owner){++failures;writer->markDwgWriteFailure();return;}
  }
  for(const auto& [leader,annotation]:leaderAnnotations){
    if(!mapping.count(leader))continue;
    const auto mapped=mapping.find(annotation);
    if(mapped==mapping.end()||mapped->second!=annotation){++failures;writer->markDwgWriteFailure();return;}
  }
  for(auto& d:dictionaries){if(d.handle==rootSource)continue;if(!closedObjects.count(d.handle)){omitted("DICTIONARY_UNQUALIFIED_CLOSURE");continue;}
    remapRootOwner(d,rootSource);
    if(!writer->writeDictionary(&d)){++failures;writer->markDwgWriteFailure();return;}mapping[d.handle]=d.handle;++emitFamilies["DICTIONARY"];}
  for(auto& u:underlayDefinitions){if(!closedObjects.count(u.handle)){omitted("UNDERLAYDEFINITION_UNQUALIFIED_CLOSURE");continue;}
    remapRootOwner(u,rootSource);
    if(!writer->writeUnderlayDefinition(&u)){++failures;writer->markDwgWriteFailure();return;}mapping[u.handle]=u.handle;++emitFamilies["UNDERLAYDEFINITION"];}
  for(auto& x:xrecords){if(!closedObjects.count(x.handle)){omitted("XRECORD_UNQUALIFIED_CLOSURE");continue;}
    remapRootOwner(x,rootSource);
    if(!writer->writeXRecord(&x)){++failures;writer->markDwgWriteFailure();return;}mapping[x.handle]=x.handle;++emitFamilies["XRECORD"];}
}
