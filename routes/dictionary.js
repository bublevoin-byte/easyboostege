import express from 'express';
import {fileURLToPath} from 'node:url';

const DATA_PATH=fileURLToPath(new URL('../shared/aisy-wikdict-en-ru-v1.json.gz',import.meta.url));

export function createDictionaryRoutes(){
  const router=express.Router();
  // Public distribution of the CC BY-SA derived data, separate from private lookups.
  router.get('/api/v1/dictionary/export',(_req,res,next)=>{
    res.set('Cache-Control','public, max-age=86400');
    res.set('Content-Type','application/gzip');
    res.set('Content-Disposition','attachment; filename="aisy-wikdict-en-ru-v1.json.gz"');
    res.sendFile(DATA_PATH,(error)=>{if(error)next(error)});
  });
  return router;
}
