// SPDX-License-Identifier: GPL-3.0-or-later
#include "../../formats/dwg/bridge/bridge.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(int argc,char **argv){
  if(argc<5){fprintf(stderr,"native-probe <dwg|dxf> input inventory projection [output version [handle owner field beforeX beforeY beforeZ afterX afterY afterZ]]\n");return 2;}
  int r=bridge_open(argv[2],!strcmp(argv[1],"dxf"));printf("read=%d\n",r);if(r>=DWG_ERR_CRITICAL)return 1;
  int i=bridge_inventory_graph(argv[3]),p=bridge_project(argv[4]);printf("inventory=%d projection=%d\n",i,p);
  if(argc>=7){
    if(argc==16){double before[3],after[3];for(int k=0;k<3;k++){before[k]=strtod(argv[10+k],NULL);after[k]=strtod(argv[13+k],NULL);}
      int patch=bridge_patch(argv[7],argv[8],argv[9],before,after,3);printf("patch=%d\n",patch);if(patch){bridge_close();return 1;}}
    int w=bridge_write(argv[5],argv[6]);printf("write=%d\n",w);if(w>=DWG_ERR_CRITICAL){bridge_close();return 1;}
  }
  bridge_close();return i||p>=DWG_ERR_CRITICAL?1:0;
}
