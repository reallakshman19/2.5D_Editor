// SPDX-License-Identifier: GPL-2.0-or-later
// Second reader: pinned libdxfrw, no writing or reconstruction on the receiver.
// The existing typed callback collector preserves actual decoded entity data.
#include "../../formats/dwg/bridge/typed-drawing.h"
#include <iostream>
#include <iomanip>

namespace {
class ReceiverDrawing : public TypedDrawing {
public:
  struct Region {
    std::uint32_t handle, owner;
    std::uint16_t version;
    std::vector<std::uint8_t> sat;
  };
  std::vector<Region> regions;

  void addModelerGeometry(const DRW_ModelerGeometry& data) override {
    if(data.eType==DRW::REGION&&data.m_modelerVersion==1)
      regions.push_back({data.handle,data.parentHandle,data.m_modelerVersion,data.m_dwgAcisPayload});
  }
};
}

int main(int argc,char** argv){
  if(argc!=2)return 2;
  ReceiverDrawing drawing;drawing.inputIsDwg=true;
  dwgRW reader(argv[1]);
  if(!reader.read(&drawing,false)){
    std::cerr<<"native reader error="<<static_cast<int>(reader.getError())<<" entityFailures="<<reader.getEntityParseFailures()<<'\n';
    for(const auto& diagnostic:reader.getIntegrityDiagnostics()){
      if(diagnostic.severity!=DwgIntegritySeverity::Error)continue;
      std::cerr<<"integrity phase="<<static_cast<int>(diagnostic.phase)
               <<" kind="<<static_cast<int>(diagnostic.kind)
               <<" section="<<diagnostic.sectionName
               <<" sectionId="<<diagnostic.sectionDescriptorId;
      if(diagnostic.hasPageId)std::cerr<<" page="<<diagnostic.pageId;
      if(diagnostic.hasFileOffset)std::cerr<<" offset="<<diagnostic.fileOffset;
      if(diagnostic.hasExpected)std::cerr<<" expected="<<diagnostic.expected;
      if(diagnostic.hasObserved)std::cerr<<" observed="<<diagnostic.observed;
      std::cerr<<'\n';
    }
    return 3;
  }
  std::cout<<std::setprecision(17)<<"{\"frames\":"<<drawing.sourceFrames.size()<<",\"parseEntityFailures\":"<<reader.getEntityParseFailures()<<",\"entities\":[";
  bool first=true;
  for(const auto& entry:drawing.entities){
    const auto& d=*entry.entity;
    auto* line=dynamic_cast<const DRW_Line*>(&d);
    auto* circle=dynamic_cast<const DRW_Circle*>(&d);
    auto* arc=dynamic_cast<const DRW_Arc*>(&d);
    auto* point=dynamic_cast<const DRW_Point*>(&d);
    auto* helix=dynamic_cast<const DRW_Helix*>(&d);
    if(entry.family!="LINE"&&entry.family!="CIRCLE"&&entry.family!="ARC"&&entry.family!="POINT"&&!helix)continue;
    if(!first)std::cout<<',';first=false;
    std::cout<<"{\"handle\":\""<<std::uppercase<<std::hex<<entry.sourceHandle<<"\",\"owner\":\""<<entry.sourceOwner<<"\""<<std::dec<<",\"type\":\""<<entry.family<<"\"";
    const char* space=entry.block ? "owned" : d.space==DRW::PaperSpace ? "paper" : "model";
    std::cout<<",\"space\":\""<<space<<"\"";
    auto coord=[](const DRW_Coord& p){std::cout<<'['<<p.x<<','<<p.y<<','<<p.z<<']';};
    if(entry.family=="LINE"&&line){std::cout<<",\"start\":";coord(line->basePoint);std::cout<<",\"end\":";coord(line->secPoint);}
    else if(entry.family=="CIRCLE"&&circle){std::cout<<",\"radius\":"<<circle->radious;}
    else if(entry.family=="ARC"&&arc){std::cout<<",\"radius\":"<<arc->radious;}
    else if(entry.family=="POINT"&&point){std::cout<<",\"point\":";coord(point->basePoint);}
    else if(helix){
      std::cout<<",\"axisBase\":";coord(helix->axisBasePt);
      std::cout<<",\"start\":";coord(helix->startPt);
      std::cout<<",\"axisVector\":";coord(helix->axisVector);
      std::cout<<",\"radius\":"<<helix->radius<<",\"turns\":"<<helix->turns
               <<",\"turnHeight\":"<<helix->turnHeight<<",\"handedness\":"<<helix->handedness
               <<",\"constraintType\":"<<static_cast<int>(helix->constraintType);
    }
    std::cout<<'}';
  }
  std::cout<<"],\"regions\":[";
  first=true;
  for(const auto& region:drawing.regions){
    if(!first)std::cout<<',';
    first=false;
    std::cout<<"{\"handle\":\""<<std::uppercase<<std::hex<<region.handle
             <<"\",\"owner\":\""<<region.owner<<"\",\"version\":"<<std::dec<<region.version
             <<",\"satHex\":\""<<std::nouppercase<<std::setfill('0')<<std::hex;
    for(auto byte:region.sat)std::cout<<std::setw(2)<<static_cast<unsigned>(byte);
    std::cout<<"\"}"<<std::dec;
  }
  std::cout<<"]}\n";return 0;
}
