// SPDX-License-Identifier: GPL-3.0-or-later
// Compile against pinned libdxfrw dx_iface.cpp and libdxfrw.a. This reader is independent of LibreDWG.
#include "dx_iface.h"
#include <cstdio>
int main(int argc,char**argv){
 if(argc!=2)return 2;
 dx_data data;dx_iface reader;
 if(!reader.fileImport(argv[1],&data,false))return 1;
 for(auto* e:data.mBlock->ent){
   if(e->eType!=DRW::LINE)continue;
   auto* l=static_cast<DRW_Line*>(e);
   std::printf("LINE %X owner=%X layer=%s start=%.17g %.17g %.17g end=%.17g %.17g %.17g\n",l->handle,l->parentHandle,l->layer.c_str(),l->basePoint.x,l->basePoint.y,l->basePoint.z,l->secPoint.x,l->secPoint.y,l->secPoint.z);
 }
 return 0;
}
