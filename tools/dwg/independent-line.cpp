// SPDX-License-Identifier: GPL-3.0-or-later
// Compile against pinned libdxfrw dx_iface.cpp and libdxfrw.a. This reader is independent of LibreDWG.
#include "dx_iface.h"
#include <cstdio>
int main(int argc,char**argv){
 if(argc!=2)return 2;
 dx_data data;dx_iface reader;
 if(!reader.fileImport(argv[1],&data,false))return 1;
 for(auto* e:data.mBlock->ent){
   if(e->eType==DRW::LINE){auto* l=static_cast<DRW_Line*>(e);
   std::printf("LINE %X owner=%X layer=%s start=%.17g %.17g %.17g end=%.17g %.17g %.17g\n",l->handle,l->parentHandle,l->layer.c_str(),l->basePoint.x,l->basePoint.y,l->basePoint.z,l->secPoint.x,l->secPoint.y,l->secPoint.z);}
   else if(e->eType==DRW::ARC){auto* a=static_cast<DRW_Arc*>(e);
     std::printf("ARC %X owner=%X layer=%s center=%.17g %.17g %.17g radius=%.17g angles=%.17g %.17g normal=%.17g %.17g %.17g\n",a->handle,a->parentHandle,a->layer.c_str(),a->basePoint.x,a->basePoint.y,a->basePoint.z,a->radious,a->staangle,a->endangle,a->extPoint.x,a->extPoint.y,a->extPoint.z);}
   else if(e->eType==DRW::CIRCLE){auto* c=static_cast<DRW_Circle*>(e);
     std::printf("CIRCLE %X owner=%X layer=%s center=%.17g %.17g %.17g radius=%.17g\n",c->handle,c->parentHandle,c->layer.c_str(),c->basePoint.x,c->basePoint.y,c->basePoint.z,c->radious);}
   else if(e->eType==DRW::POINT){auto* p=static_cast<DRW_Point*>(e);
     std::printf("POINT %X owner=%X layer=%s point=%.17g %.17g %.17g\n",p->handle,p->parentHandle,p->layer.c_str(),p->basePoint.x,p->basePoint.y,p->basePoint.z);}
 }
 return 0;
}
