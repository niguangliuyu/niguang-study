import { t } from './i18n';
export async function showPdf(bytes: Uint8Array, body: HTMLElement, dialog: HTMLDialogElement, active: () => boolean, fail: (e: unknown) => void) {
  const pdfjs=await import('pdfjs-dist'); const worker=await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  if(!active())return;
  pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
  const resource=(folder:string)=>new URL(`./pdf/${folder}/`,location.href).href;
  const task=pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true,cMapUrl:resource('cmaps'),cMapPacked:true,standardFontDataUrl:resource('standard_fonts'),wasmUrl:resource('wasm')});
  const pdf=await task.promise;
  if(!active()){void task.destroy();return;}
  const observer=new MutationObserver(()=>{if(!dialog.isConnected){void task.destroy();observer.disconnect();}});
  observer.observe(document.body,{childList:true});
  body.innerHTML=`<div class="pdf-controls"><button class="secondary" data-prev aria-label="${t("上一页")}">${t("上一页")}</button><span data-page></span><button class="secondary" data-next aria-label="${t("下一页")}">${t("下一页")}</button><label class="pdf-zoom-control">${t("缩放")}<input type="range" min="75" max="250" step="25" value="100" aria-label="${t("PDF缩放")}"><output>100%</output></label></div><div class="pdf-scroll"><canvas class="pdf-canvas"></canvas></div>`;
  let page=1,rendering=false,zoom=100,pending=false;
  const draw=async()=>{
    if(!active())return;if(rendering){pending=true;return;}rendering=true;
    try{
      const p=await pdf.getPage(page),initial=p.getViewport({scale:1});
      const width=Math.min(900,body.clientWidth-16)*zoom/100,viewport=p.getViewport({scale:Math.min(4,width/initial.width*Math.min(devicePixelRatio,2))});
      const canvas=body.querySelector<HTMLCanvasElement>('canvas')!;canvas.width=viewport.width;canvas.height=viewport.height;canvas.style.width=`${width}px`;canvas.style.maxWidth='none';
      await p.render({canvas,viewport}).promise;
      if(!active())return;
      body.querySelector('[data-page]')!.textContent=`${page} / ${pdf.numPages}`;
      body.querySelector<HTMLButtonElement>('[data-prev]')!.disabled=page===1;body.querySelector<HTMLButtonElement>('[data-next]')!.disabled=page===pdf.numPages;
    }catch(e){if(active())fail(e);}finally{rendering=false;if(pending&&active()){pending=false;void draw();}}
  };
  body.querySelector('[data-prev]')!.addEventListener('click',()=>{if(!rendering&&page>1){page--;void draw();}});
  body.querySelector('[data-next]')!.addEventListener('click',()=>{if(!rendering&&page<pdf.numPages){page++;void draw();}});
  body.querySelector<HTMLInputElement>(t("[aria-label=\"PDF缩放\"]"))!.oninput=e=>{zoom=Number((e.target as HTMLInputElement).value);body.querySelector('output')!.textContent=`${zoom}%`;void draw();};
  await draw();
}
