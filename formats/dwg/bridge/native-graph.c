// SPDX-License-Identifier: GPL-3.0-or-later
// Native-reader observations only: capture typed references and populated
// opaque bytes, keeping unparsed fields explicitly outside the contract.
#include "bridge.h"
#include "dwg_api.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
static void quoted(FILE* f,const char* s){fputc('"',f);for(;s&&*s;s++){unsigned char c=*s;if(c=='"'||c=='\\')fprintf(f,"\\%c",c);else if(c<32)fprintf(f,"\\u%04x",c);else fputc(c,f);}fputc('"',f);}
static void hx(FILE* f,unsigned long long h){fprintf(f,"\"%llX\"",h);}
static void ref(FILE* f,BITCODE_H h){if(h)hx(f,h->absolute_ref);else fputs("null",f);}
static void fieldref(FILE* f,const char* key,BITCODE_H h){fprintf(f,",\"%s\":",key);ref(f,h);}
static void refs(FILE* f,BITCODE_H *p,unsigned n){if(n>1000000||(!p&&n)){fputs("null",f);return;}fputc('[',f);for(unsigned i=0;i<n;i++){if(i)fputc(',',f);ref(f,p[i]);}fputc(']',f);}
static void arrayref(FILE* f,const char* key,BITCODE_H* p,unsigned n){fprintf(f,",\"%s\":",key);refs(f,p,n);}
static void blob(FILE* f,const unsigned char* p,unsigned n){
  // Count/absence stay explicit; exact bytes only within the receipt budget.
  if(n>65536||(!p&&n)){fputs("null",f);return;}fputc('"',f);for(unsigned i=0;i<n;i++)fprintf(f,"%02x",p[i]);fputc('"',f);
}
// Bounded actual modeler carrier bytes (not reconstructed surfaces).
static void modeler(FILE* f,Dwg_Entity__3DSOLID* x){
  if(!x)return;
  fprintf(f,",\"modelerVersion\":%u,\"modelerEmpty\":%u,\"modelerBlockCount\":%u,\"modelerPayload\":",x->version,x->acis_empty,x->num_blocks);
  int complete=1;
  if(x->acis_empty)fputs("[]",f);
  else if(x->version==1&&x->num_blocks<=256&&x->block_size&&x->encr_sat_data){
    unsigned total=0;fputc('[',f);
    for(unsigned i=0;i<x->num_blocks;i++){
      unsigned n=x->block_size[i];if(i)fputc(',',f);
      if(n>65536-total||(!x->encr_sat_data[i]&&n)){fputs("null",f);complete=0;}
      else{blob(f,(unsigned char*)x->encr_sat_data[i],n);total+=n;}
    }
    fputc(']',f);
  }else if(x->version==2&&x->sab_size<=65536&&x->acis_data){
    fputc('[',f);blob(f,x->acis_data,x->sab_size);fputc(']',f);
  }else{fputs("null",f);complete=0;}
  fprintf(f,",\"modelerPayloadComplete\":%s",complete?"true":"false");
  fieldref(f,"modelerHistory",x->history_id);
}
static void underlay(FILE* f,Dwg_Entity_UNDERLAY* x){
  if(!x)return;fieldref(f,"underlayDefinition",x->definition_id);
  fputs(",\"underlayTransform\":[",f);
  const double values[]={x->ins_pt.x,x->ins_pt.y,x->ins_pt.z,x->scale.x,x->scale.y,x->scale.z,x->angle,x->extrusion.x,x->extrusion.y,x->extrusion.z};
  for(unsigned i=0;i<sizeof(values)/sizeof(values[0]);i++){if(i)fputc(',',f);if(isfinite(values[i]))fprintf(f,"%.17g",values[i]);else fputs("null",f);}
  fprintf(f,"],\"underlayAppearance\":[%u,%u,%u]",x->flag,x->contrast,x->fade);
  fputs(",\"underlayClip\":",f);if(x->num_clip_verts>5000||(!x->clip_verts&&x->num_clip_verts))fputs("null",f);
  else{fputc('[',f);for(unsigned i=0;i<x->num_clip_verts;i++){if(i)fputc(',',f);if(isfinite(x->clip_verts[i].x)&&isfinite(x->clip_verts[i].y))fprintf(f,"[%.17g,%.17g]",x->clip_verts[i].x,x->clip_verts[i].y);else fputs("null",f);}fputc(']',f);}
}
static void eeds(FILE* f,Dwg_Eed* p,unsigned n){
  if(n>100000||(!p&&n)){fputs("null",f);return;}
  fputc('[',f);for(unsigned i=0;i<n;i++){if(i)fputc(',',f);fprintf(f,"{\"size\":%u,\"appId\":",p[i].size);hx(f,p[i].handle.value);fputs(",\"raw\":",f);blob(f,p[i].raw,p[i].size);fputc('}',f);}fputc(']',f);
}
static void num(FILE* f,double v){if(isfinite(v))fprintf(f,"%.17g",v);else fputs("null",f);}
// Dictionary names are observed as ASCII where possible. Non-ASCII names
// are retained as bounded code units (not claimed as decoded UTF-8).
static void dictionary_keys(FILE* f,Dwg_Object* o,BITCODE_T* names,unsigned n){
  fputs(",\"dictionaryKeys\":",f);
  if(n>100000||(!names&&n)){fputs("null",f);return;}
  int wide=o->parent&&o->parent->header.version>=R_2007a;
  fputc('[',f);for(unsigned i=0;i<n;i++){if(i)fputc(',',f);if(!names[i]){fputs("null",f);continue;}
    unsigned len=0;while(len<4096&&(wide?((BITCODE_TU)names[i])[len]:(unsigned char)names[i][len]))len++;
    if(len==4096){fputs("null",f);continue;}
    fputc('[',f);for(unsigned j=0;j<len;j++){if(j)fputc(',',f);fprintf(f,"%u",wide?(unsigned)((BITCODE_TU)names[i])[j]:(unsigned)(unsigned char)names[i][j]);}fputc(']',f);
  }fputc(']',f);
}
static void xrecord_values(FILE* f,Dwg_Object_XRECORD* x){
  fputs(",\"xrecordPayload\":",f);if(x->num_xdata>100000||(!x->xdata&&x->num_xdata)){fputs("null",f);return;}
  unsigned n=0;Dwg_Resbuf* r=x->xdata;fputc('[',f);
  for(;r&&n<x->num_xdata;r=r->nextrb,n++){
    if(n)fputc(',',f);fprintf(f,"{\"code\":%d,\"value\":",r->type);
    switch(dwg_resbuf_value_type(r->type)){
    case DWG_VT_STRING:case DWG_VT_BINARY:{unsigned wide=dwg_resbuf_value_type(r->type)==DWG_VT_STRING&&r->value.str.is_tu;
      fprintf(f,"{\"wide\":%u,\"codepage\":%u,\"bytes\":",wide,r->value.str.codepage);
      blob(f,(unsigned char*)r->value.str.u.data,r->value.str.size*(wide?2u:1u));fputc('}',f);break;}
    case DWG_VT_POINT3D:fputc('[',f);num(f,r->value.pt[0]);fputc(',',f);num(f,r->value.pt[1]);fputc(',',f);num(f,r->value.pt[2]);fputc(']',f);break;
    case DWG_VT_REAL:num(f,r->value.dbl);break;
    case DWG_VT_INT16:fprintf(f,"%d",r->value.i16);break;
    case DWG_VT_INT32:fprintf(f,"%d",r->value.i32);break;
    case DWG_VT_INT8:case DWG_VT_BOOL:fprintf(f,"%d",r->value.i8);break;
    case DWG_VT_INT64:fprintf(f,"\"%lld\"",(long long)r->value.i64);break;
    case DWG_VT_HANDLE:case DWG_VT_OBJECTID:fputs("null,\"reference\":",f);hx(f,r->value.absref);break;
    default:fputs("null",f);break;
    }fputc('}',f);
  }fputc(']',f);fprintf(f,",\"xrecordPayloadComplete\":%s",n==x->num_xdata&&!r?"true":"false");
}
static int patched_field(const Dwg_Object* o,const char* key){
  switch(o->fixedtype){
  case DWG_TYPE_LINE:return !strcmp(key,"start")||!strcmp(key,"end")||!strcmp(key,"z_is_zero");
  case DWG_TYPE_CIRCLE:return !strcmp(key,"center")||!strcmp(key,"radius");
  case DWG_TYPE_ARC:return !strcmp(key,"center")||!strcmp(key,"radius")||!strcmp(key,"start_angle")||!strcmp(key,"end_angle");
  case DWG_TYPE_POINT:return !strcmp(key,"x")||!strcmp(key,"y")||!strcmp(key,"z");
  case DWG_TYPE_INSERT:return !strcmp(key,"rotation");default:return 0;}
}
// Unknown/custom fallback structures can be far smaller than their named
// class description. Only expose metadata for concrete decoder structures
// with both a recognized fixed type and its exact named C layout.
static const char* concrete_type(const Dwg_Object* o){
  const char* n=NULL;
#define QUALIFIED(T) case DWG_TYPE_##T: n=#T;break;
  switch(o->fixedtype){
    QUALIFIED(LINE) QUALIFIED(CIRCLE) QUALIFIED(ARC) QUALIFIED(POINT) QUALIFIED(INSERT)
    QUALIFIED(LWPOLYLINE) QUALIFIED(POLYLINE_2D) QUALIFIED(POLYLINE_3D) QUALIFIED(VERTEX_2D) QUALIFIED(VERTEX_3D)
    QUALIFIED(ELLIPSE) QUALIFIED(SPLINE) QUALIFIED(HELIX) QUALIFIED(TEXT) QUALIFIED(MTEXT) QUALIFIED(ATTRIB) QUALIFIED(ATTDEF) QUALIFIED(HATCH)
    QUALIFIED(RAY) QUALIFIED(XLINE) QUALIFIED(LEADER) QUALIFIED(SOLID) QUALIFIED(TRACE) QUALIFIED(_3DFACE)
    QUALIFIED(BLOCK_HEADER) QUALIFIED(BLOCK_CONTROL) QUALIFIED(LAYER) QUALIFIED(LTYPE) QUALIFIED(STYLE) QUALIFIED(APPID)
    QUALIFIED(DIMSTYLE) QUALIFIED(VPORT) QUALIFIED(VIEW) QUALIFIED(UCS) QUALIFIED(DICTIONARY) QUALIFIED(XRECORD) QUALIFIED(LAYOUT)
    default:break;
  }
#undef QUALIFIED
  return n&&o->name&&!strcmp(n,o->name)?n:NULL;
}
static void typed_fields(FILE* f,Dwg_Object* o,void* data){
  const char* name=concrete_type(o);
  const Dwg_DYNAPI_field* fields=name?dwg_dynapi_entity_fields(name):NULL;
  fputs(",\"typedRefs\":{",f);int first=1;
  if(data&&fields)for(const Dwg_DYNAPI_field* t=fields;t->name;t++)if(!strcmp(t->type,"H")&&t->size==sizeof(BITCODE_H)){
    BITCODE_H value=NULL;memcpy(&value,(char*)data+t->offset,sizeof(value));if(!first)fputc(',',f);first=0;quoted(f,t->name);fputc(':',f);ref(f,value);}
  fputs("},\"fields\":{",f);first=1;
  if(data&&fields)for(const Dwg_DYNAPI_field* t=fields;t->name;t++){
    // Only representation-explicit scalar/coordinate fields; no blind reads
    // of variable arrays, unions, pointers, or internal bookkeeping values.
    if(t->dxf<=0||patched_field(o,t->name))continue;
    const char* type=t->type;int isreal=!strcmp(type,"BD")||!strcmp(type,"RD")||!strcmp(type,"BT");
    int coord=!strcmp(type,"3BD")||!strcmp(type,"3RD")||!strcmp(type,"BE")?3:!strcmp(type,"2BD")||!strcmp(type,"2RD")?2:0;
    int integer=!strcmp(type,"B")||!strcmp(type,"BB")||!strcmp(type,"RC")||!strcmp(type,"BS")||!strcmp(type,"BL")||!strcmp(type,"RS")||!strcmp(type,"RL")||!strcmp(type,"RCd")||!strcmp(type,"BSd")||!strcmp(type,"BLd")||!strcmp(type,"RSd")||!strcmp(type,"RLd");
    int valid=(isreal&&t->size==sizeof(double))||(coord&&t->size==coord*sizeof(double))||(integer&&!t->is_malloc&&(t->size==1||t->size==2||t->size==4));
    if(!valid)continue;
    if(!first)fputc(',',f);first=0;quoted(f,t->name);fputc(':',f);char* p=(char*)data+t->offset;
    if(isreal){double v;memcpy(&v,p,sizeof(v));num(f,v);}else if(coord){double v[3]={0};memcpy(v,p,t->size);fputc('[',f);for(int i=0;i<coord;i++){if(i)fputc(',',f);num(f,v[i]);}fputc(']',f);}else{
      unsigned long long v=0;if(t->size==1){unsigned char x;memcpy(&x,p,1);v=x;}else if(t->size==2){uint16_t x;memcpy(&x,p,2);v=x;}else{uint32_t x;memcpy(&x,p,4);v=x;}
      if(type[strlen(type)-1]=='d'){long long n=t->size==1?(int8_t)v:t->size==2?(int16_t)v:(int32_t)v;fprintf(f,"%lld",n);}else fprintf(f,"%llu",v);}
  }
  fputs("},\"metadataFieldCount\":",f);unsigned n=0;if(fields)for(const Dwg_DYNAPI_field* t=fields;t->name;t++)n++;fprintf(f,"%u",n);
}
void bridge_native_graph(FILE* f,Dwg_Object* o){
  int entity=o->supertype==DWG_SUPERTYPE_ENTITY&&o->tio.entity,object=o->supertype==DWG_SUPERTYPE_OBJECT&&o->tio.object;
  fputs(",\"graph\":{\"schema\":1,\"owner\":",f);hx(f,owner_of(o));
  if(entity){Dwg_Object_Entity* e=o->tio.entity;
    fieldref(f,"layer",e->layer);fieldref(f,"linetype",e->ltype);fieldref(f,"material",e->material);fieldref(f,"plotStyle",e->plotstyle);fieldref(f,"shadow",e->shadow);
    fieldref(f,"fullVisualStyle",e->full_visualstyle);fieldref(f,"faceVisualStyle",e->face_visualstyle);fieldref(f,"edgeVisualStyle",e->edge_visualstyle);
    fieldref(f,"extensionDictionary",e->xdicobjhandle);arrayref(f,"reactors",e->reactors,e->num_reactors);fputs(",\"eed\":",f);eeds(f,e->eed,e->num_eed);
    fprintf(f,",\"dataStorage\":%d,\"lineweight\":%u,\"invisible\":%u,\"linetypeScale\":",e->has_ds_data,e->linewt,e->invisible);num(f,e->ltype_scale);
    fprintf(f,",\"linetypeMode\":%u",e->ltype_flags);
    typed_fields(f,o,e->tio.LINE);
    switch(o->fixedtype){
    case DWG_TYPE__3DSOLID:case DWG_TYPE_REGION:case DWG_TYPE_BODY:modeler(f,e->tio._3DSOLID);break;
    case DWG_TYPE_PDFUNDERLAY:case DWG_TYPE_DGNUNDERLAY:case DWG_TYPE_DWFUNDERLAY:underlay(f,e->tio.PDFUNDERLAY);break;
    case DWG_TYPE_INSERT:if(e->tio.INSERT)arrayref(f,"compoundChildren",e->tio.INSERT->attribs,e->tio.INSERT->num_owned);break;
    case DWG_TYPE_POLYLINE_2D:if(e->tio.POLYLINE_2D)arrayref(f,"compoundChildren",e->tio.POLYLINE_2D->vertex,e->tio.POLYLINE_2D->num_owned);break;
    case DWG_TYPE_POLYLINE_3D:if(e->tio.POLYLINE_3D)arrayref(f,"compoundChildren",e->tio.POLYLINE_3D->vertex,e->tio.POLYLINE_3D->num_owned);break;
    default:break;
    }
  }else if(object){Dwg_Object_Object* d=o->tio.object;
    fieldref(f,"extensionDictionary",d->xdicobjhandle);arrayref(f,"reactors",d->reactors,d->num_reactors);fputs(",\"eed\":",f);eeds(f,d->eed,d->num_eed);fprintf(f,",\"dataStorage\":%d",d->has_ds_data);
    typed_fields(f,o,d->tio.DICTIONARY);
    if(o->fixedtype==DWG_TYPE_DICTIONARY&&d->tio.DICTIONARY){Dwg_Object_DICTIONARY* x=d->tio.DICTIONARY;arrayref(f,"dictionaryChildren",x->itemhandles,x->numitems);dictionary_keys(f,o,x->texts,x->numitems);}
    if(o->fixedtype==DWG_TYPE_DICTIONARYWDFLT&&d->tio.DICTIONARYWDFLT){Dwg_Object_DICTIONARYWDFLT* x=d->tio.DICTIONARYWDFLT;arrayref(f,"dictionaryChildren",x->itemhandles,x->numitems);dictionary_keys(f,o,x->texts,x->numitems);fieldref(f,"dictionaryDefault",x->defaultid);}
    if(o->fixedtype==DWG_TYPE_XRECORD&&d->tio.XRECORD){Dwg_Object_XRECORD* x=d->tio.XRECORD;arrayref(f,"xrecordRefs",x->objid_handles,x->num_objid_handles);fprintf(f,",\"xrecordBytes\":%u,\"xrecordValues\":%u",x->xdata_size,x->num_xdata);xrecord_values(f,x);}
    if(o->fixedtype==DWG_TYPE_BLOCK_HEADER&&d->tio.BLOCK_HEADER){Dwg_Object_BLOCK_HEADER* x=d->tio.BLOCK_HEADER;arrayref(f,"ownedEntities",x->entities,x->num_owned);arrayref(f,"inserts",x->inserts,x->num_inserts);}
    if(o->fixedtype==DWG_TYPE_LAYOUT&&d->tio.LAYOUT){Dwg_Object_LAYOUT* x=d->tio.LAYOUT;arrayref(f,"viewports",x->viewports,x->num_viewports);}
  }
  fprintf(f,",\"opaqueBits\":%u,\"opaqueRestBits\":%u,\"opaque\":",o->num_unknown_bits,o->num_unknown_rest);blob(f,o->unknown_bits,o->num_unknown_bits/8u+(o->num_unknown_bits%8u!=0));fputs(",\"opaqueRest\":",f);blob(f,o->unknown_rest,o->num_unknown_rest/8u+(o->num_unknown_rest%8u!=0));fputc('}',f);
}
