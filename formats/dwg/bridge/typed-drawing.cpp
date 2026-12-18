// SPDX-License-Identifier: GPL-2.0-or-later
#include "typed-drawing.h"
#include "libdxfrw.h"
#include <algorithm>
#include <cctype>
#include <cstring>
#include <iomanip>
#include <iostream>
#include <locale>

namespace {
std::string upper(std::string value){for(auto& c:value)c=static_cast<char>(std::toupper(static_cast<unsigned char>(c)));return value;}
std::uint32_t rootHandle(const std::string& name){
  auto n=upper(name);if(n=="*MODEL_SPACE"||n=="$MODEL_SPACE")return DRW::DwgModelSpaceBlockRecordHandle;
  if(n=="*PAPER_SPACE"||n=="$PAPER_SPACE")return DRW::DwgPaperSpaceBlockRecordHandle;return 0;
}
void quote(std::ostream& out,const std::string& s){out<<'"';for(unsigned char c:s){if(c=='"'||c=='\\')out<<'\\'<<c;else if(c<32)out<<"\\u00"<<std::hex<<std::setw(2)<<std::setfill('0')<<int(c)<<std::dec;else out<<c;}out<<'"';}
void counts(std::ostream& out,const std::map<std::string,std::size_t>& data){out<<'{';bool first=true;for(auto& [k,n]:data){if(!first)out<<',';first=false;quote(out,k);out<<':'<<n;}out<<'}';}
void hx(std::ostream& out,std::uint32_t v){out<<'"'<<std::uppercase<<std::hex<<v<<std::dec<<'"';}
}
void TypedDrawing::setBlock(int handle){
  current=0;for(std::size_t i=0;i<blocks.size();++i)if(blocks[i].data.parentHandle==static_cast<std::uint32_t>(handle)){current=i+1;return;}
}
void TypedDrawing::addText(const DRW_Text& d){
  if(auto* r=dynamic_cast<const DRW_RText*>(&d))entity(*r,"RTEXT",&dwgRW::writeRText);
  else if(auto* a=dynamic_cast<const DRW_ArcAlignedText*>(&d))entity(*a,"ARCALIGNEDTEXT",&dwgRW::writeArcAlignedText);
  else entity(d,"TEXT",&dwgRW::writeText);
}
void TypedDrawing::writeDimstyles(){
  for(auto& style:dimstyles){
    const auto sourceHandle=style.handle;
    // Table entries are registered before entity and object closure is known.
    if(!style.reactorHandles.empty()||style.xDictHandle||style.hasDataStorageBinaryData())
      omitted("DIMSTYLE:unresolved_common_references");
    style.reactorHandles.clear();
    style.xDictHandle=0;
    style.setDwgCommonObjectState(0,1,false);
    if(writer->addDimstyle(&style)){
      if(sourceHandle)mapping[sourceHandle]=style.handle;
      ++emitFamilies["DIMSTYLE"];
    }else{
      omitted("DIMSTYLE");
      ++failures;
    }
  }
}
bool TypedDrawing::reserveEntities(){
  std::map<std::uint32_t,std::vector<Entry*>> groups;
  std::map<std::uint32_t,std::size_t> frames;
  for(const auto& f:sourceFrames)if(f.m_handle)++frames[f.m_handle];
  for(auto& e:entities)if(e.sourceHandle)groups[e.sourceHandle].push_back(&e);
  for(auto& [h,entries]:groups)if(entries.size()>1){
    // A native frame is a single identity even if the callback traverses it
    // twice. Do not coalesce distinct coincident geometry or ambiguous owners.
    const auto& first=*entries.front();
    bool repeated=inputIsDwg&&frames[h]==1;
    for(auto* e:entries)repeated=repeated&&e->family==first.family&&e->sourceOwner==first.sourceOwner&&e->block==first.block;
    for(std::size_t i=repeated?1:0;i<entries.size();++i){entries[i]->eligible=false;omitted(repeated?"DUPLICATE_NATIVE_CALLBACK":"AMBIGUOUS_SOURCE_HANDLE");}
  }
  std::set<std::uint32_t> handles;
  auto reserve=[&](DRW_Entity& d,std::uint32_t h){
    if(!h)return true;
    if(!handles.insert(h).second)return false;
    if(h<0x30){d.handle=0;return true;}
    return writer->reserveHandle(h);
  };
  for(auto& e:entities)if(e.eligible){
    if(!reserve(*e.entity,e.sourceHandle))return false;
    if(auto* pl=dynamic_cast<DRW_Polyline*>(e.entity.get())){
      e.sourceSeqEnd=pl->dwgSeqEndHandle();
      for(auto& v:pl->vertlist)if(v)e.children.emplace_back(v.get(),v->handle);
    }else if(auto* ins=dynamic_cast<DRW_Insert*>(e.entity.get())){
      e.sourceSeqEnd=ins->seqendH.ref;
      for(auto& v:ins->attlist)if(v)e.children.emplace_back(v.get(),v->handle);
    }
  }
  for(auto& e:entities)if(e.eligible)for(auto [child,h]:e.children)if(!reserve(*child,h)){
    e.eligible=false;omitted(e.family+":ambiguous_child_handle");break;
  }
  if(inputIsDwg&&sourceVersion==targetVersion)for(const auto& e:entities){
    const auto* leader=dynamic_cast<const DRW_Leader*>(e.entity.get());
    if(!e.eligible||!e.sourceHandle||!leader||!leader->annotHandle)continue;
    const auto target=groups.find(leader->annotHandle);
    if(target==groups.end()||target->first<0x30||target->second.size()!=1)continue;
    const auto& annotation=*target->second.front();
    if(annotation.eligible&&annotation.family=="MTEXT"&&annotation.sourceOwner==e.sourceOwner&&annotation.block==e.block)
      leaderAnnotations.emplace(e.sourceHandle,annotation.sourceHandle);
  }
  return true;
}
void TypedDrawing::writeEntry(Entry& e,std::uint32_t owner){
  if(!e.eligible)return;
  auto& d=*e.entity;
  if(e.family=="ACAD_TABLE"){omitted("ACAD_TABLE:typed_table_encoder_unavailable");return;}
  if(e.family=="MULTILEADER"&&targetVersion<DRW::AC1024){omitted("MULTILEADER:target_encoder_unsupported");return;}
  if(e.family=="ATTDEF"&&(owner==DRW::DwgModelSpaceBlockRecordHandle||owner==DRW::DwgPaperSpaceBlockRecordHandle)){
    omitted("ATTDEF:root_layout_encoder_unsupported");return;
  }
  if(auto* u=dynamic_cast<DRW_Underlay*>(&d)){
    if(!closedObjects.count(u->definitionHandle)){omitted("UNDERLAY:unresolved_definition");return;}
  }

  // Table registers allocate new handles. Never forward stale source table
  // pointers into a different graph; named-layer/linetype lookup is native.
  const auto remap=[this](std::uint32_t h){auto i=mapping.find(h);return i==mapping.end()?0u:i->second;};
  auto common=[&](DRW_Entity& item){
    item.setDwgLayerHandle(remap(item.dwgLayerHandle()));
    item.setDwgLinetypeHandle(remap(item.dwgLinetypeHandle()));
    if(auto* t=dynamic_cast<DRW_Text*>(&item))t->styleH.ref=remap(t->styleH.ref);
  };
  common(d);for(auto [child,h]:e.children)common(*child);
  d.parentHandle=owner;
  if(owner==DRW::DwgPaperSpaceBlockRecordHandle)d.space=DRW::PaperSpace;
  else if(owner==DRW::DwgModelSpaceBlockRecordHandle)d.space=DRW::ModelSpace;

  if(auto* insert=dynamic_cast<DRW_Insert*>(&d)){
    auto h=remap(insert->blockRecH.ref);
    if(!h)for(auto& b:blocks)if(upper(b.data.name)==upper(insert->name)){h=b.outputHandle;break;}
    if(!h){omitted(e.family+":unresolved_block");++failures;return;}insert->blockRecH.ref=h;
  }
  // The reference graph has not yet been proven closed. Keep unsupported
  // references out of the new graph rather than pointing into unrelated data.
  if(d.material||d.plotStyle||d.shadowHandle||d.fullVisualStyleHandle||d.faceVisualStyleHandle||d.edgeVisualStyleHandle){
    omitted(e.family+":unresolved_material_or_visual_reference");
    d.material=DRW::MaterialByLayer;d.plotStyle=DRW::DefaultPlotStyle;d.shadowHandle=0;d.fullVisualStyleHandle=0;d.faceVisualStyleHandle=0;d.edgeVisualStyleHandle=0;
  }
  const auto extension=underlayExtensions.find(e.sourceHandle);
  const bool retainExtension=extension!=underlayExtensions.end()&&extension->second==d.xDictHandle;
  if((d.xDictHandle&&!retainExtension)||!d.reactorHandles.empty())omitted(e.family+":extension_or_reactors");
  if(!retainExtension)d.xDictHandle=0;
  d.reactorHandles.clear();
  if(auto* leader=dynamic_cast<DRW_Leader*>(&d);leader&&leader->annotHandle&&!leaderAnnotations.count(e.sourceHandle)){
    omitted("LEADER:unresolved_annotation");leader->annotHandle=0;
  }
  if(e.emit(*writer)){
    if(e.sourceHandle)mapping[e.sourceHandle]=d.handle;
    for(auto [child,h]:e.children)if(h&&child->handle)mapping[h]=child->handle;
    if(e.sourceSeqEnd){
      if(auto* pl=dynamic_cast<DRW_Polyline*>(&d)){if(pl->dwgSeqEndHandle())mapping[e.sourceSeqEnd]=pl->dwgSeqEndHandle();}
      if(auto* ins=dynamic_cast<DRW_Insert*>(&d)){if(ins->seqendH.ref)mapping[e.sourceSeqEnd]=ins->seqendH.ref;}
    }
    ++emitFamilies[e.family];
  }
  else{omitted(e.family+":encode");++failures;}
}
void TypedDrawing::writeBlocks(){
  // Register all block names before emitting any INSERT (forward references).
  std::set<std::string> names;
  for(auto& b:blocks){const auto name=upper(b.data.name);if(!names.insert(name).second){omitted("DUPLICATE_BLOCK_NAME");++failures;continue;}
    b.outputHandle=rootHandle(name);
    if(!b.outputHandle){if(name.rfind("*PAPER_SPACE",0)==0||!b.data.xrefPath.empty()){omitted("UNSUPPORTED_LAYOUT_OR_XREF_BLOCK");++failures;continue;}
      b.outputHandle=writer->defineBlock(b.data.name,b.data.basePoint,b.data.insUnits);}
    if(!b.outputHandle){omitted("BLOCK_DEFINITION");++failures;continue;}
    if(b.data.parentHandle)mapping[b.data.parentHandle]=b.outputHandle;
    if(b.data.flags||!b.data.previewData.empty())omitted("BLOCK_METADATA_NOT_VERIFIED");
    ++emitFamilies["BLOCK_RECORD"];
  }
  std::vector<std::vector<Entry*>> members(blocks.size());
  for(auto& e:entities)if(e.block&&e.block<=members.size())members[e.block-1].push_back(&e);
  for(std::size_t i=0;i<blocks.size();++i){auto& b=blocks[i];if(!b.outputHandle||rootHandle(b.data.name))continue;
    if(!writer->beginBlockContent(b.outputHandle)){omitted("BLOCK_SCOPE");++failures;continue;}
    for(auto* e:members[i])writeEntry(*e,b.outputHandle);
    if(!writer->endBlockContent()){++failures;omitted("BLOCK_SCOPE_END");writer->markDwgWriteFailure();}
  }
}
void TypedDrawing::writeEntities(){
  for(auto& e:entities){if(e.block){auto& b=blocks[e.block-1];if(!b.outputHandle){omitted(e.family+":missing_block");continue;}if(!rootHandle(b.data.name))continue;writeEntry(e,b.outputHandle);}
    else writeEntry(e,e.entity->space==DRW::PaperSpace?DRW::DwgPaperSpaceBlockRecordHandle:DRW::DwgModelSpaceBlockRecordHandle);}
}
bool TypedDrawing::report(const char* path,int sourceRead,int writeStatus,const dwgRW& output)const{
  std::ofstream out(path,std::ios::binary);if(!out)return false;out.imbue(std::locale::classic());
  out<<"{\"sourceRead\":"<<sourceRead<<",\"writeStatus\":"<<writeStatus<<",\"sourceNative\":"<<(inputIsDwg?"true":"false")<<",\"sourceFrames\":"<<sourceFrames.size()<<",\"capturedEntities\":"<<entities.size()<<",\"emittedEntities\":"<<output.getSuccessfulEntityWriteCount()<<",\"writerSkips\":"<<output.getWriteSkipCounters().total()<<",\"failures\":"<<failures<<",\"readFamilies\":";counts(out,readFamilies);out<<",\"emitFamilies\":";counts(out,emitFamilies);out<<",\"omissions\":";counts(out,omissions);out<<",\"mapping\":[";
  bool first=true;for(auto& [a,b]:mapping){if(!first)out<<',';first=false;out<<'[';hx(out,a);out<<',';hx(out,b);out<<']';}out<<"],\"diagnostic\":";quote(out,output.getLastDiagnostic().code);out<<",\"frames\":[";first=true;
  for(auto& f:sourceFrames){if(!first)out<<',';first=false;out<<"{\"handle\":";hx(out,f.m_handle);out<<",\"owner\":";hx(out,f.m_parentHandle);out<<",\"family\":";quote(out,f.m_recordName);out<<",\"carrier\":"<<int(f.m_carrier)<<",\"validatedLinks\":"<<(f.m_commonHandleDataValidated?"true":"false")<<",\"xDict\":";hx(out,f.m_xDictHandle);out<<",\"reactors\":[";bool r=true;for(auto h:f.m_reactorHandles){if(!r)out<<',';r=false;hx(out,h);}out<<"]}";}out<<"]}\n";return static_cast<bool>(out);
}
extern "C" int bridge_typed_drawing(const char* input,const char* output,const char* target,const char* kind,const char* patches,const char* report){
  if(!input||!output||!target||!kind||!patches||!report)return 2;
  DRW::Version version=DRW::UNKNOWNV;for(auto e:DRW::dwgVersionStrings)if(e.first&&!std::strcmp(e.first,target))version=e.second;
  if(version<DRW::AC1015||version>DRW::AC1032)return 2;
  TypedDrawing model;dwgRW writer(output);model.writer=&writer;model.targetVersion=version;
  bool read=false;
  if(!std::strcmp(kind,"dwg")){model.inputIsDwg=true;dwgRW reader(input);read=reader.read(&model,false);model.sourceVersion=reader.getVersion();
    model.omissions["SOURCE_ENTITY_PARSE_FAILURES"]+=reader.getEntityParseFailures();model.omissions["SOURCE_OBJECT_PARSE_FAILURES"]+=reader.getObjectParseFailures();
    for(auto& [k,n]:reader.getSkippedUnsupportedObjects())model.omissions["SOURCE_UNSUPPORTED:"+k]+=n;
    for(auto& [k,n]:reader.getSkippedCustomClasses())model.omissions["SOURCE_CUSTOM:"+k]+=n;
  }else if(!std::strcmp(kind,"dxf")){dxfRW reader(input);read=reader.read(&model,false);}else return 2;
  if(!read){model.report(report,1,2,writer);return 3;}
  if(!model.patch(patches)||!model.reserveEntities()||!model.prepareObjectClosure()){model.report(report,0,3,writer);return 4;}
  const bool ok=writer.write(&model,version,false);
  if(!model.report(report,0,ok?0:1,writer))return 5;
  return ok?0:6;
}
#ifndef __EMSCRIPTEN__
int main(int argc,char** argv){return argc==7?bridge_typed_drawing(argv[1],argv[2],argv[3],argv[4],argv[5],argv[6]):2;}
#endif
