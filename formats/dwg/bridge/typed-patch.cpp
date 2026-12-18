// SPDX-License-Identifier: GPL-2.0-or-later
#include "typed-drawing.h"
#include <cmath>
#include <limits>
#include <locale>
namespace {
bool near(double a,double b){return std::isfinite(a)&&std::isfinite(b)&&std::abs(a-b)<=1e-8;}
bool angle(double a,double b){return near(std::atan2(std::sin(a-b),std::cos(a-b)),0);}
bool point(DRW_Coord& p,const double* before,const double* after){if(!near(p.x,before[0])||!near(p.y,before[1])||!near(p.z,before[2]))return false;p={after[0],after[1],after[2]};return true;}
bool scalar(double& p,const double* before,const double* after,bool radius=false){if(!near(p,before[0])||(radius&&after[0]<=0))return false;p=after[0];return true;}
bool apply(TypedDrawing::Entry& entry,const std::string& field,int n,const double* a,const double* b){
  auto* e=entry.entity.get();
  if(entry.family=="LINE"&&n==3){auto* p=dynamic_cast<DRW_Line*>(e);return field=="start"?point(p->basePoint,a,b):field=="end"&&point(p->secPoint,a,b);}
  if(entry.family=="CIRCLE"||entry.family=="ARC"){
    auto* p=dynamic_cast<DRW_Circle*>(e);if(!p)return false;
    if(n==3&&field=="center")return point(p->basePoint,a,b);if(n==1&&field=="radius")return scalar(p->radious,a,b,true);
    if(auto* arc=dynamic_cast<DRW_Arc*>(p);arc&&n==2&&field=="angles"&&angle(arc->staangle,a[0])&&angle(arc->endangle,a[1])){arc->staangle=b[0];arc->endangle=b[1];return true;}
  }
  if(entry.family=="POINT"&&n==3&&field=="point")return point(dynamic_cast<DRW_Point*>(e)->basePoint,a,b);
  if(entry.family=="INSERT"&&n==1&&field=="rotation")return scalar(dynamic_cast<DRW_Insert*>(e)->angle,a,b);
  return false;
}
}
bool TypedDrawing::patch(const char* path){
  std::ifstream in(path);in.imbue(std::locale::classic());std::size_t n;if(!(in>>n)||n>entities.size()*3)return false;
  std::set<std::pair<std::uint32_t,std::string>> seen;
  for(std::size_t i=0;i<n;i++){std::uint64_t h,owner;std::string field,space;int count;
    if(!(in>>std::hex>>h>>owner>>std::dec>>space>>field>>count)||h==0||h>UINT32_MAX||owner>UINT32_MAX||count<1||count>3||!seen.insert({static_cast<std::uint32_t>(h),field}).second)return false;
    double a[3]={},b[3]={};for(int j=0;j<count;j++)if(!(in>>a[j])||!std::isfinite(a[j]))return false;for(int j=0;j<count;j++)if(!(in>>b[j])||!std::isfinite(b[j]))return false;
    Entry* found=nullptr;for(auto& e:entities)if(e.sourceHandle==h){if(found)return false;found=&e;}
    if(!found)return false;
    // Model/paper source callbacks sometimes omit the implicit owner. Only
    // accept an independently bound root-space patch, never a nested block.
    const bool implicit=found->sourceOwner==0&&((space=="model"&&found->entity->space==DRW::ModelSpace)||(space=="paper"&&found->entity->space==DRW::PaperSpace))&&found->block==0;
    if(found->sourceOwner!=owner&&!implicit)return false;
    if(!apply(*found,field,count,a,b))return false;
  }
  std::string trailing;return !(in>>trailing);
}
