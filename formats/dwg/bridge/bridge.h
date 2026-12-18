// SPDX-License-Identifier: GPL-3.0-or-later
#ifndef DWG_BRIDGE_H
#define DWG_BRIDGE_H
#include "dwg.h"
#include <stdio.h>
void bridge_native_graph(FILE* f,Dwg_Object* obj);
extern Dwg_Data *drawing;
unsigned long long owner_of(Dwg_Object *obj);
int bridge_open(const char *path, int dxf);
int bridge_inventory(const char *path);
int bridge_inventory_graph(const char *path);
int bridge_project(const char *path);
int bridge_patch(const char *handle, const char *owner, const char *kind,
                 const double *before, const double *after, int count);
int bridge_write(const char *path, const char *version);
void bridge_close(void);
#endif
