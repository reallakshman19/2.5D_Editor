// Audit only: wait for acknowledged native source, never manufacture a command
// completion. Keep the original 10-second transaction observation bound.
export async function waitForNativeAuditIdle(page){
 const initial=await page.evaluate(()=>window.__viewerShell.getCadSession().getTransactionStatus());
 if(!initial.pending)return initial;
 try{await page.waitForFunction(id=>{const s=window.__viewerShell.getCadSession().getTransactionStatus();return s.documentId===id&&s.pending===0;},initial.documentId,{timeout:10000});}
 catch(error){const actual=await page.evaluate(()=>window.__viewerShell.getCadSession().getTransactionStatus());throw Error('Native audit acknowledgement timeout '+JSON.stringify({initial,actual}),{cause:error});}
 return page.evaluate(()=>window.__viewerShell.getCadSession().getTransactionStatus());
}
