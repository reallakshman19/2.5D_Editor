// SPDX-License-Identifier: GPL-2.0-or-later
// Optional local writer for explicit geometry-only copies; not a native graph rewriter.
#include "libdwgr.h"
#include <iostream>
#include <fstream>
#include <cmath>
#include <vector>
#include <cstring>
#include <locale>

struct Item { std::string type; std::vector<double> v; int count; };
class Writer final : public DRW_Interface {
  dwgRW& w; int units; const std::vector<Item>& items;
public:
  bool ok=true;
  Writer(dwgRW& w,int units,const std::vector<Item>& items):w(w),units(units),items(items){}
  void writeHeader(DRW_Header& h) override {h.addInt("$INSUNITS",units,70);}
  void writeEntities() override {
    for(const auto& item:items){
      const auto& v=item.v; DRW_Coord a{v[0],v[1],v[2]};
      if(item.type=="LINE"){DRW_Line e;e.basePoint=a;e.secPoint={v[3],v[4],v[5]};ok=w.writeLine(&e)&&ok;}
      else if(item.type=="CIRCLE"){DRW_Circle e;e.basePoint=a;e.radious=v[3];ok=w.writeCircle(&e)&&ok;}
      else if(item.type=="ARC"){DRW_Arc e;e.basePoint=a;e.radious=v[3];e.staangle=v[4];e.endangle=v[5];ok=w.writeArc(&e)&&ok;}
      else if(item.type=="POINT"){DRW_Point e;e.basePoint=a;ok=w.writePoint(&e)&&ok;}
      else if(item.type=="ELLIPSE"){DRW_Ellipse e;e.basePoint=a;e.secPoint={v[3],v[4],v[5]};e.ratio=v[6];e.staparam=v[7];e.endparam=v[8];ok=w.writeEllipse(&e)&&ok;}
      else if(item.type=="LWPOLYLINE"){
        DRW_LWPolyline e;e.flags=static_cast<int>(v[0]);e.elevation=v[1];e.width=v[2];e.thickness=v[3];
        for(size_t j=4;j<v.size();j+=5){auto vertex=e.addVertex();vertex->x=v[j];vertex->y=v[j+1];vertex->bulge=v[j+2];vertex->stawidth=v[j+3];vertex->endwidth=v[j+4];}
        e.vertexnum=static_cast<int>(e.vertlist.size());ok=w.writeLWPolyline(&e)&&ok;
      }
    }
  }
#define N(name) void name() override {}
  N(writeBlocks) N(writeBlockRecords) N(writeLTypes) N(writeLayers) N(writeTextstyles) N(writeVports) N(writeDimstyles) N(writeObjects) N(writeAppId) N(endBlock)
#undef N
#define R(name,T) void name(const T&) override {}
#define P(name,T) void name(const T*) override {}
  P(addHeader,DRW_Header) R(addLType,DRW_LType) R(addLayer,DRW_Layer) R(addDimStyle,DRW_Dimstyle) R(addVport,DRW_Vport) R(addTextStyle,DRW_Textstyle) R(addAppId,DRW_AppId) R(addBlock,DRW_Block)
  R(addPoint,DRW_Point) R(addLine,DRW_Line) R(addRay,DRW_Ray) R(addXline,DRW_Xline) R(addArc,DRW_Arc) R(addCircle,DRW_Circle) R(addEllipse,DRW_Ellipse) R(addLWPolyline,DRW_LWPolyline) R(addPolyline,DRW_Polyline) P(addSpline,DRW_Spline) R(addKnot,DRW_Entity) R(addInsert,DRW_Insert) R(addTrace,DRW_Trace) R(add3dFace,DRW_3Dface) R(addSolid,DRW_Solid) R(addMText,DRW_MText) R(addText,DRW_Text)
  P(addDimAlign,DRW_DimAligned) P(addDimLinear,DRW_DimLinear) P(addDimRadial,DRW_DimRadial) P(addDimDiametric,DRW_DimDiametric) P(addDimAngular,DRW_DimAngular) P(addDimAngular3P,DRW_DimAngular3p) P(addDimOrdinate,DRW_DimOrdinate) P(addLeader,DRW_Leader) P(addHatch,DRW_Hatch) R(addViewport,DRW_Viewport) P(addImage,DRW_Image) P(linkImage,DRW_ImageDef) P(addComment,char)
  void setBlock(int) override {}
#undef R
#undef P
};
extern "C" int bridge_geometry_copy(const char* input,const char* output,const char* target){
 if(!input||!output||!target)return 2;
 std::ifstream f(input); f.imbue(std::locale::classic()); int units,n;if(!(f>>units>>n)||units<0||units>24||n<0||n>1000000)return 2;
 std::vector<Item> items;
 for(int i=0;i<n;i++){Item item;if(!(f>>item.type>>item.count))return 2;
 int count=item.type=="LINE"||item.type=="ARC"?6:item.type=="CIRCLE"?4:item.type=="POINT"?3:item.type=="ELLIPSE"?9:item.type=="LWPOLYLINE"&&item.count>=14&&(item.count-4)%5==0&&item.count<=5000004?item.count:0;
 if(!count||item.count!=count)return 2;
 item.v.resize(count);
 for(int j=0;j<count;j++)if(!(f>>item.v[j])||!std::isfinite(item.v[j]))return 2;
 if((item.type=="ARC"||item.type=="CIRCLE")&&item.v[3]<=0)return 2;
 if(item.type=="ELLIPSE"&&(item.v[6]<=0||item.v[6]>1))return 2;
 if(item.type=="LWPOLYLINE"&&(item.v[0]!=0&&item.v[0]!=1&&item.v[0]!=128&&item.v[0]!=129))return 2;
 items.push_back(std::move(item));}
 std::string trailing;if(f>>trailing)return 2;
 DRW::Version version=DRW::UNKNOWNV;
 for(auto entry:DRW::dwgVersionStrings)if(entry.first&&strcmp(entry.first,target)==0)version=entry.second;
 if(version<DRW::AC1015||version>DRW::AC1032)return 2;
 dwgRW w(output);Writer iface(w,units,items);
 bool ok=w.write(&iface,version,false)&&iface.ok;
 std::cout<<"write "<<ok<<" error "<<static_cast<int>(w.getError())<<"\n";
 return ok?0:1;
}

#ifndef __EMSCRIPTEN__
int main(int argc,char** argv){return argc==4?bridge_geometry_copy(argv[1],argv[2],argv[3]):2;}
#endif
