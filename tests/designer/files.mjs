// Project files for the jobs that start from a prepared model.
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createProject,serializeProject} from '../../core/engineering/project-format.js';
import {newEngine,sketchL101,finishL101,sketchFrame} from './models.mjs';
export function projectFile(engine,name){const file=path.join(mkdtempSync(path.join(tmpdir(),'designer-')),name+'.solidplan');writeFileSync(file,serializeProject(createProject(engine.getState(),name)));return file;}
/** L-101 finished (J2) and the frame (J8) in one project. */
export async function lineAndFrame(){const engine=newEngine();await sketchL101(engine);await finishL101(engine);await sketchFrame(engine);return {engine,file:projectFile(engine,'line-and-frame'),routes:engine.getRoutes().length};}
