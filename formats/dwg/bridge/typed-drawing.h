// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "libdwgr.h"
#include <functional>
#include <memory>
#include <map>
#include <set>
#include <vector>
#include <fstream>
#include <string>

// Typed drawing reconstruction. Source object handles remain the keys of the
// audit; a new file can remap table/block handles and regenerate controls.
// Unsupported native frames never masquerade as reconstructed records.
class TypedDrawing : public DRW_Interface {
public:
  struct Entry {
    std::shared_ptr<DRW_Entity> entity;
    std::string family;
    std::function<bool(dwgRW&)> emit;
    std::uint32_t sourceHandle, sourceOwner;
    std::size_t block;
    bool eligible=true;
    std::vector<std::pair<DRW_Entity*,std::uint32_t>> children;
    std::uint32_t sourceSeqEnd=0;
  };
  struct Block { DRW_Block data; std::uint32_t outputHandle=0; };
  std::vector<Entry> entities;
  std::vector<Block> blocks;
  std::vector<DRW_DwgFramePublication> sourceFrames;
  std::map<std::string,std::size_t> omissions, readFamilies, emitFamilies;
  std::map<std::uint32_t,std::uint32_t> mapping;
  std::vector<DRW_Dictionary> dictionaries;
  std::vector<DRW_XRecord> xrecords;
  std::vector<DRW_UnderlayDefinition> underlayDefinitions;
  std::set<std::uint32_t> closedObjects;
  std::map<std::uint32_t,std::uint32_t> underlayExtensions;
  std::map<std::uint32_t,std::uint32_t> leaderAnnotations;
  std::vector<DRW_Dictionary::Entry> rootEntries;
  std::uint32_t rootSource=0;
  DRW_Header header;
  dwgRW* writer=nullptr;
  std::size_t current=0, failures=0;
  bool inputIsDwg=false;
  DRW::Version targetVersion=DRW::UNKNOWNV;
  DRW::Version sourceVersion=DRW::UNKNOWNV;
  void omitted(const std::string& family) { ++omissions[family]; }
  void addDwgFramePublication(const DRW_DwgFramePublication& frame) override { sourceFrames.push_back(frame); }
  void addHeader(const DRW_Header* data) override { if(data)header=*data; }
  void writeHeader(DRW_Header& value) override { value=header; }
  void addBlock(const DRW_Block& data) override { blocks.push_back({data,0});current=blocks.size(); }
  void endBlock() override {current=0;}
  void setBlock(int handle) override;
  void addUnsupportedObject(const DRW_UnsupportedObject& data) override { omitted(data.m_recordName.empty()?"UNKNOWN_DWG_FRAME":data.m_recordName); }
  void addRawDxfEntity(const DRW_RawDxfObject& data) override { omitted(data.name); }
  void addRawDxfObject(const DRW_RawDxfObject& data) override { omitted(data.name); }
  void addRawDxfSection(const DRW_RawDxfSection&) override { omitted("RAW_DXF_SECTION"); }
  void addDictionary(const DRW_Dictionary& d) override { dictionaries.push_back(d);++readFamilies["DICTIONARY"]; }
  void addXRecord(const DRW_XRecord& d) override { xrecords.push_back(d);++readFamilies["XRECORD"]; }
  void addLayout(const DRW_Layout&) override { omitted("LAYOUT"); }
  void addMaterial(const DRW_Material&) override { omitted("MATERIAL"); }
  void addGroup(const DRW_Group&) override { omitted("GROUP"); }
  void addDynamicBlockObject(const DRW_DynamicBlockObject&) override { omitted("DYNAMIC_BLOCK_OBJECT"); }
  void addAcShHistoryObject(const DRW_AcShHistoryObject&) override { omitted("ACSH_HISTORY"); }
  void addModelerGeometry(const DRW_ModelerGeometry& d) override {
    if(!inputIsDwg&&d.hasInlineDxfSatRegion())entity(d,"REGION",&dwgRW::writeRegion);
    else omitted("MODELER_GEOMETRY");
  }
  void addProxyEntity(const DRW_ProxyEntity&) override { omitted("PROXY_ENTITY"); }
  void addProxyObject(const DRW_ProxyObject&) override { omitted("PROXY_OBJECT"); }
  void addUnderlay(const DRW_Underlay* data) override {if(data)entity(*data,"UNDERLAY",&dwgRW::writeUnderlay);}
  void linkUnderlay(const DRW_UnderlayDefinition* data) override {if(data){underlayDefinitions.push_back(*data);++readFamilies["UNDERLAYDEFINITION"];}}
  void addImage(const DRW_Image*) override { omitted("IMAGE"); }
  void linkImage(const DRW_ImageDef*) override { omitted("IMAGEDEF"); }
  void addKnot(const DRW_Entity&) override { omitted("SPLINE_KNOT_CALLBACK"); }
  void addComment(const char*) override {}
  template<class T> void entity(const T& value,const char* family,bool (dwgRW::*emit)(T*)) {
    auto item=std::make_shared<T>(value);++readFamilies[family];
    entities.push_back({item,family,[item,emit](dwgRW& w){return (w.*emit)(item.get());},value.handle,value.parentHandle,current});
  }
  template<class T> void dimension(const T* value,const char* family) {
    if(value){auto item=std::make_shared<T>(*value);++readFamilies[family];
      entities.push_back({item,family,[item](dwgRW& w){return w.writeDimension(item.get());},value->handle,value->parentHandle,current});}
  }
#define ENTITY(callback,T,method,name) void callback(const T& d) override {entity(d,name,&dwgRW::method);}
#define POINTER(callback,T,method,name) void callback(const T* d) override {if(d)entity(*d,name,&dwgRW::method);}
  ENTITY(addPoint,DRW_Point,writePoint,"POINT") ENTITY(addLine,DRW_Line,writeLine,"LINE")
  ENTITY(add3DLine,DRW_3DLine,write3DLine,"3DLINE") ENTITY(addRay,DRW_Ray,writeRay,"RAY") ENTITY(addXline,DRW_Xline,writeXline,"XLINE")
  ENTITY(addArc,DRW_Arc,writeArc,"ARC") ENTITY(addCircle,DRW_Circle,writeCircle,"CIRCLE") ENTITY(addEllipse,DRW_Ellipse,writeEllipse,"ELLIPSE")
  ENTITY(addLWPolyline,DRW_LWPolyline,writeLWPolyline,"LWPOLYLINE") ENTITY(addPolyline,DRW_Polyline,writePolyline,"POLYLINE")
  ENTITY(addInsert,DRW_Insert,writeInsert,"INSERT") ENTITY(addTrace,DRW_Trace,writeTrace,"TRACE") ENTITY(add3dFace,DRW_3Dface,write3dface,"3DFACE")
  ENTITY(addSolid,DRW_Solid,writeSolid,"SOLID") ENTITY(addMText,DRW_MText,writeMText,"MTEXT")
  ENTITY(addAttDef,DRW_Attdef,writeAttdef,"ATTDEF") ENTITY(addViewport,DRW_Viewport,writeViewport,"VIEWPORT")
  ENTITY(addTable,DRW_Table,writeTable,"ACAD_TABLE") ENTITY(addMesh,DRW_Mesh,writeMesh,"MESH")
  ENTITY(addShape,DRW_Shape,writeShape,"SHAPE") ENTITY(addTolerance,DRW_Tolerance,writeTolerance,"TOLERANCE")
  POINTER(addSpline,DRW_Spline,writeSpline,"SPLINE") POINTER(addHelix,DRW_Helix,writeHelix,"HELIX")
  POINTER(addLeader,DRW_Leader,writeLeader,"LEADER") POINTER(addHatch,DRW_Hatch,writeHatch,"HATCH")
  POINTER(addMPolygon,DRW_MPolygon,writeMPolygon,"MPOLYGON") POINTER(addMLine,DRW_MLine,writeMLine,"MLINE")
  POINTER(addMLeader,DRW_MLeader,writeMLeader,"MULTILEADER")
#undef ENTITY
#undef POINTER
  void addText(const DRW_Text& d) override;
#define DIM(callback,T) void callback(const T* d) override {dimension(d,"DIMENSION");}
  DIM(addDimAlign,DRW_DimAligned) DIM(addDimLinear,DRW_DimLinear) DIM(addDimRadial,DRW_DimRadial)
  DIM(addDimDiametric,DRW_DimDiametric) DIM(addDimAngular,DRW_DimAngular) DIM(addDimAngular3P,DRW_DimAngular3p) DIM(addDimOrdinate,DRW_DimOrdinate)
#undef DIM
#define TABLE(type,member,read,write,method,label) \
  std::vector<type> member; \
  void read(const type& d) override {member.push_back(d); ++readFamilies[label];} \
  void write() override {for(auto& v:member){auto old=v.handle;if((writer->*(&dwgRW::method))(&v)){if(old)mapping[old]=v.handle;++emitFamilies[label];}else{omitted(label);++failures;}}}
  TABLE(DRW_LType,ltypes,addLType,writeLTypes,addLType,"LTYPE")
  TABLE(DRW_Layer,layers,addLayer,writeLayers,addLayer,"LAYER")
  TABLE(DRW_Textstyle,styles,addTextStyle,writeTextstyles,addTextstyle,"STYLE")
  TABLE(DRW_Vport,vports,addVport,writeVports,addVport,"VPORT")
  TABLE(DRW_AppId,appids,addAppId,writeAppId,addAppId,"APPID")
  TABLE(DRW_UCS,ucs,addUCS,writeUCSs,addUCS,"UCS")
  TABLE(DRW_View,views,addView,writeViews,addView,"VIEW")
#undef TABLE
  std::vector<DRW_Dimstyle> dimstyles;
  void addDimStyle(const DRW_Dimstyle& d) override {dimstyles.push_back(d);++readFamilies["DIMSTYLE"];}
  void writeDimstyles() override;
  void writeBlockRecords() override {}
  void writeBlocks() override;
  void writeEntities() override;
  void writeObjects() override;
  void writeDwgClasses() override;
  bool prepareObjectClosure();
  void writeEntry(Entry& e,std::uint32_t owner);
  bool reserveEntities();
  bool patch(const char* patchPath);
  bool report(const char* path,int sourceRead,int writeStatus,const dwgRW& output) const;
};
