// SPDX-License-Identifier: GPL-3.0-or-later
#include "bridge.h"
#include "dwg_api.h"
#include <math.h>
#include <string.h>
int bridge_new(int units) {
  bridge_close();
  if(units<0||units>24)return DWG_ERR_INVALIDDWG;
  drawing=dwg_new_Document(R_2000,units==1||units==2,0);
  if(!drawing)return DWG_ERR_OUTOFMEM;
  drawing->header_vars.INSUNITS=units;
  return 0;
}
int bridge_add_simple(const char *type,const double *v,int count) {
  if(!drawing||count<3||count>6)return 1;
  for(int i=0;i<count;i++)if(!isfinite(v[i]))return 1;
  Dwg_Object *o=dwg_model_space_object(drawing);
  if(!o||!o->tio.object||!o->tio.object->tio.BLOCK_HEADER)return 1;
  Dwg_Object_BLOCK_HEADER *b=o->tio.object->tio.BLOCK_HEADER;
  dwg_point_3d a={v[0],v[1],v[2]};
  if(!strcmp(type,"LINE")&&count==6){dwg_point_3d end={v[3],v[4],v[5]};return dwg_add_LINE(b,&a,&end)?0:1;}
  if(!strcmp(type,"CIRCLE")&&count==4&&v[3]>0)return dwg_add_CIRCLE(b,&a,v[3])?0:1;
  if(!strcmp(type,"ARC")&&count==6&&v[3]>0)return dwg_add_ARC(b,&a,v[3],v[4],v[5])?0:1;
  if(!strcmp(type,"POINT")&&count==3)return dwg_add_POINT(b,&a)?0:1;
  return 1;
}
