// SPDX-License-Identifier: GPL-3.0-or-later
#include "bridge.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#ifdef DWG_LEGACY_API
#include "out_dxf.h"
#endif
Dwg_Data *drawing;
void bridge_close(void) {
  if (drawing) { dwg_free(drawing); free(drawing); drawing = NULL; }
}
int bridge_open(const char *path, int dxf) {
  bridge_close();
  drawing = calloc(1, sizeof(*drawing));
  if (!drawing) return DWG_ERR_OUTOFMEM;
  drawing->header.version = drawing->header.from_version = R_INVALID;
  int result = dxf ? dxf_read_file(path, drawing) : dwg_read_file(path, drawing);
  if (result >= DWG_ERR_CRITICAL) bridge_close();
  return result;
}
unsigned long long owner_of(Dwg_Object *obj) {
  if (obj->supertype == DWG_SUPERTYPE_ENTITY && obj->tio.entity) {
    Dwg_Object_Entity *e = obj->tio.entity;
    if (e->ownerhandle) return e->ownerhandle->absolute_ref;
    Dwg_Object *owner = e->entmode == 2 ? dwg_model_space_object(drawing) :
      e->entmode == 1 ? dwg_paper_space_object(drawing) : NULL;
    return owner ? owner->handle.value : 0;
  }
  return obj->supertype==DWG_SUPERTYPE_OBJECT && obj->tio.object && obj->tio.object->ownerhandle ?
    obj->tio.object->ownerhandle->absolute_ref : 0;
}
static void str(FILE *f,const char *s) {
  fputc('"',f);
  for (; s && *s; s++) {
    unsigned char c=*s;
    if(c=='"' || c=='\\') { fputc('\\',f); fputc(c,f); }
    else if(c<32 || c>=127) fprintf(f,"\\u%04x",c);
    else fputc(c,f);
  }
  fputc('"',f);
}
static void num(FILE *f,double x) { if(isfinite(x)) fprintf(f,"%.17g",x); else fputs("null",f); }
static void xyz(FILE *f,double x,double y,double z) { fputc('[',f);num(f,x);fputc(',',f);num(f,y);fputc(',',f);num(f,z);fputc(']',f); }
#define XYZ(p) xyz(f,(p).x,(p).y,(p).z)
static void geometry(FILE *f,Dwg_Object *o) {
  if(o->supertype!=DWG_SUPERTYPE_ENTITY || !o->tio.entity) return;
  switch(o->fixedtype) {
    case DWG_TYPE_LINE: {
      Dwg_Entity_LINE *p=o->tio.entity->tio.LINE;
      if(!p)break;
      fputs(",\"start\":",f); XYZ(p->start); fputs(",\"end\":",f); XYZ(p->end);
      break;
    }
    case DWG_TYPE_CIRCLE: {
      Dwg_Entity_CIRCLE *p=o->tio.entity->tio.CIRCLE;
      if(!p)break;
      fputs(",\"center\":",f);XYZ(p->center);fputs(",\"radius\":",f);num(f,p->radius);
      fputs(",\"normal\":",f);XYZ(p->extrusion);break;
    }
    case DWG_TYPE_ARC: {
      Dwg_Entity_ARC *p=o->tio.entity->tio.ARC;
      if(!p)break;
      fputs(",\"center\":",f);XYZ(p->center);fputs(",\"radius\":",f);num(f,p->radius);
      fputs(",\"angles\":[",f);num(f,p->start_angle);fputc(',',f);num(f,p->end_angle);fputc(']',f);
      fputs(",\"normal\":",f);XYZ(p->extrusion);break;
    }
    case DWG_TYPE_POINT: {
      Dwg_Entity_POINT *p=o->tio.entity->tio.POINT;
      if(p){fputs(",\"point\":",f);xyz(f,p->x,p->y,p->z);}break;
    }
    case DWG_TYPE_INSERT: {
      Dwg_Entity_INSERT *p=o->tio.entity->tio.INSERT;
      if(!p)break;
      fputs(",\"insertion\":",f);XYZ(p->ins_pt);fputs(",\"scale\":",f);XYZ(p->scale);
      fputs(",\"rotation\":",f);num(f,p->rotation);
      fprintf(f,",\"blockHex\":\"%llX\"",p->block_header?(unsigned long long)p->block_header->absolute_ref:0ULL);
      break;
    }
    default: break;
  }
}
static int inventory(const char *path,int graph) {
  if(!drawing)return DWG_ERR_INVALIDDWG;
  FILE *f=fopen(path,"wb"); if(!f)return DWG_ERR_IOERROR;
  fprintf(f,"{\"units\":%d,\"objects\":[",drawing->header_vars.INSUNITS);
  for(unsigned i=0;i<drawing->num_objects;i++) {
    Dwg_Object *o=&drawing->object[i];
    if(i)fputc(',',f);
    fprintf(f,"{\"handleHex\":\"%llX\",\"ownerHex\":\"%llX\",\"type\":",
      (unsigned long long)o->handle.value,owner_of(o));str(f,o->dxfname?o->dxfname:o->name);
    int isentity=o->supertype==DWG_SUPERTYPE_ENTITY && o->tio.entity;
    fprintf(f,",\"entity\":%s,\"space\":",isentity?"true":"false");
    str(f,isentity?(o->tio.entity->entmode==2?"model":o->tio.entity->entmode==1?"paper":"owned"):"object");
    if(isentity) {
      Dwg_Object_Entity *e=o->tio.entity;
      fprintf(f,",\"layerHex\":\"%llX\",\"color\":%d",e->layer?(unsigned long long)e->layer->absolute_ref:0ULL,e->color.index);
    }
    fprintf(f,",\"unknownBits\":%u",(unsigned)(o->num_unknown_bits+o->num_unknown_rest));
    geometry(f,o); if(graph)bridge_native_graph(f,o); fputc('}',f);
  }
  fputs("]}\n",f); return fclose(f)?DWG_ERR_IOERROR:0;
}
int bridge_inventory(const char *path){return inventory(path,0);}
int bridge_inventory_graph(const char *path){return inventory(path,1);}
int bridge_project(const char *path) {
  if(!drawing)return DWG_ERR_INVALIDDWG;
  #ifdef DWG_LEGACY_API
  Bit_Chain dat={0}; dat.version=drawing->header.version; dat.from_version=drawing->header.from_version; dat.codepage=drawing->header.codepage;
  dat.fh=fopen(path,"wb");if(!dat.fh)return DWG_ERR_IOERROR;
  int result=dwg_write_dxf(&dat,drawing);if(fclose(dat.fh))result|=DWG_ERR_IOERROR;return result;
#else
  return dxf_write_file(path,drawing,0);
#endif
}
