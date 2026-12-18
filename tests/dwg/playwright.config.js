import {defineConfig} from '@playwright/test';
const executablePath=process.env.CHROMIUM_EXECUTABLE;
export default defineConfig({
  testDir:'.',testMatch:['browser.test.js','geometry-browser.test.js','identity-browser.test.js','original-copy-browser.test.js','patch-save-browser.test.js'],timeout:90000,
  use:{headless:true,viewport:{width:1500,height:900},acceptDownloads:true,launchOptions:executablePath?{executablePath,downloadsPath:process.env.DWG_EVIDENCE,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']}:{}},
  projects:[{name:'chromium',use:{browserName:'chromium'}},...(process.env.DWG_FIREFOX==='1'?[{name:'firefox',use:{browserName:'firefox'}}]:[])],
  webServer:{command:'node ../cad-test-server.mjs',env:{CAD_TEST_PORT:'3098'},url:'http://127.0.0.1:3098/index.html',reuseExistingServer:true,timeout:30000},
});
