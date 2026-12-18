// SPDX-License-Identifier: GPL-2.0-or-later
// Second reader: pinned libdxfrw, no writing or reconstruction on the receiver.
// The existing typed callback collector preserves actual decoded entity data.
#include "../../formats/dwg/bridge/typed-drawing.h"
#include <iostream>
#include <iomanip>
int main(int argc,char** argv){
  if(argc!=2)return 2;
  TypedDrawing drawing;drawing.inputIsDwg=true;
  dwgRW reader(argv[1]);
  if(!reader.read(&drawing,false)){std::cerr<<"native reader error="<<static_cast<int>(reader.getError())<<" entityFailures="<<reader.getEntityParseFailures()<<"\n";return 3;}
  std::cout<<std::setprecision(17)<<"{\"frames\":"<<drawing.sourceFrames.size()<<",\"parseEntityFailures\":"<<reader.getEntityParseFailures()<<",\"entities\":[";
  bool first=true;
  for(const auto& entry:drawing.entities){
    const auto& d=*entry.entity;
    auto* line=dynamic_cast<const DRW_Line*>(&d);
    auto* circle=dynamic_cast<const DRW_Circle*>(&d);
    auto* arc=dynamic_cast<const DRW_Arc*>(&d);
    auto* point=dynamic_cast<const DRW_Point*>(&d);
    if(entry.family!="LINE"&&entry.family!="CIRCLE"&&entry.family!="ARC"&&entry.family!="POINT")continue;
    if(!first)std::cout<<',';first=false;
    std::cout<<"{\"handle\":\""<<std::uppercase<<std::hex<<entry.sourceHandle<<"\",\"owner\":\""<<entry.sourceOwner<<"\""<<std::dec<<",\"type\":\""<<entry.family<<"\"";
    auto coord=[](const DRW_Coord& p){std::cout<<'['<<p.x<<','<<p.y<<','<<p.z<<']';};
    if(entry.family=="LINE"&&line){std::cout<<",\"start\":";coord(line->basePoint);std::cout<<",\"end\":";coord(line->secPoint);}
    else if(entry.family=="CIRCLE"&&circle){std::cout<<",\"radius\":"<<circle->radious;}
    else if(entry.family=="ARC"&&arc){std::cout<<",\"radius\":"<<arc->radious;}
    else if(entry.family=="POINT"&&point){std::cout<<",\"point\":";coord(point->basePoint);}
    std::cout<<'}';
  }
  std::cout<<"]}\n";return 0;
}
