// SPDX-License-Identifier: GPL-3.0-or-later
#include "bridge.h"
#include <stdlib.h>
#include <string.h>
#include <math.h>
static Dwg_Object *unique(const char *handle,const char *owner) {
  if(!drawing || !handle || !owner || !*handle || !*owner)return NULL;
  char *end;unsigned long long h=strtoull(handle,&end,16);if(*end||!h)return NULL;
  unsigned long long own=strtoull(owner,&end,16);if(*end)return NULL;
  Dwg_Object *found=NULL;
  for(unsigned i=0;i<drawing->num_objects;i++) {
    Dwg_Object *o=&drawing->object[i];
    if(o->handle.value==h){if(found)return NULL;found=o;}
  }
  return found && owner_of(found)==own && found->supertype==DWG_SUPERTYPE_ENTITY ? found : NULL;
}
static int match(double a,double b) { return isfinite(a)&&isfinite(b)&&fabs(a-b)<=1e-8; }
#define MATCH_P(p) (match((p).x,before[0])&&match((p).y,before[1])&&match((p).z,before[2]))
#define SET_P(p) do {(p).x=after[0];(p).y=after[1];(p).z=after[2];}while(0)
int bridge_patch(const char *handle,const char *owner,const char *kind,
                 const double *before,const double *after,int count) {
  Dwg_Object *o=unique(handle,owner);if(!o||!o->tio.entity)return 1;
  if(count<1||count>3)return 2;
  for(int i=0;i<count;i++)if(!isfinite(before[i])||!isfinite(after[i]))return 2;
  Dwg_Object_Entity *e=o->tio.entity;
  if(o->fixedtype==DWG_TYPE_LINE && count==3) {
    Dwg_Entity_LINE *p=e->tio.LINE;if(!p)return 2;
    if(!strcmp(kind,"start")&&MATCH_P(p->start)){SET_P(p->start);p->z_is_zero=0;return 0;}
    if(!strcmp(kind,"end")&&MATCH_P(p->end)){SET_P(p->end);p->z_is_zero=0;return 0;}
  }
  if(o->fixedtype==DWG_TYPE_CIRCLE) {
    Dwg_Entity_CIRCLE *p=e->tio.CIRCLE;if(!p)return 2;
    if(!strcmp(kind,"radius")&&count==1&&after[0]>0&&match(p->radius,before[0])){p->radius=after[0];return 0;}
    if(!strcmp(kind,"center")&&count==3&&MATCH_P(p->center)){SET_P(p->center);return 0;}
  }
  if(o->fixedtype==DWG_TYPE_ARC) {
    Dwg_Entity_ARC *p=e->tio.ARC;if(!p)return 2;
    if(count==3&&!strcmp(kind,"center")&&MATCH_P(p->center)){SET_P(p->center);return 0;}
    if(count==1&&!strcmp(kind,"radius")&&after[0]>0&&match(p->radius,before[0])){p->radius=after[0];return 0;}
    if(count==2&&!strcmp(kind,"angles")&&match(p->start_angle,before[0])&&match(p->end_angle,before[1])){
      p->start_angle=atan2(sin(after[0]),cos(after[0]));p->end_angle=atan2(sin(after[1]),cos(after[1]));return 0;}
  }
  if(o->fixedtype==DWG_TYPE_POINT && count==3 && !strcmp(kind,"point")) {
    Dwg_Entity_POINT *p=e->tio.POINT;
    if(p&&match(p->x,before[0])&&match(p->y,before[1])&&match(p->z,before[2])){
      p->x=after[0];p->y=after[1];p->z=after[2];return 0;
    }
  }
  if(o->fixedtype==DWG_TYPE_INSERT && count==1 && !strcmp(kind,"rotation")) {
    Dwg_Entity_INSERT *p=e->tio.INSERT;
    if(p&&match(p->rotation,before[0])){p->rotation=after[0];return 0;}
  }
  return 3;
}
int bridge_write(const char *path,const char *version) {
  if(!drawing||!version)return DWG_ERR_INVALIDDWG;
  Dwg_Version_Type v=R_INVALID;
  if(!strcmp(version,"AC1015"))v=R_2000;
  else if(!strcmp(version,"AC1018"))v=R_2004;
  else if(!strcmp(version,"AC1021"))v=R_2007;
  else if(!strcmp(version,"AC1024"))v=R_2010;
  else if(!strcmp(version,"AC1027"))v=R_2013;
  else if(!strcmp(version,"AC1032"))v=R_2018;
  if(v==R_INVALID)return DWG_ERR_INVALIDDWG;
  drawing->header.version=v;
  return dwg_write_file(path,drawing);
}
