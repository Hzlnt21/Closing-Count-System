import assert from 'node:assert/strict';
import {createHash, createHmac, randomBytes, randomUUID} from 'node:crypto';
import {createReadStream, statSync} from 'node:fs';
import {createServer, request} from 'node:http';
import {isIP} from 'node:net';
import {resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {initializeDatabase, appPool} from './database.mjs';
import {controllerLock} from '../../demo/private-state.mjs';
import {catalogFor, manifest} from './generation.mjs';
import {createApp} from '../src/app.mjs';
import {hashPassword} from '../src/passwords.mjs';
import {page} from './recruiter-page.mjs';

const host = 'demo-closing.exvelabs.com';
const origin = 'https://' + host;
const apkRoute = '/recruiter/closing-count-demo.apk';
const accountPattern = /^ccr\.[a-f0-9]{24}\.(rani|dimas|arif|dewi)$/;
const tokenPrefix = 'cc05c656a202';
const digest = value => createHash('sha256').update(value).digest('hex');
const sessionHours = 8;
const apkDigested = '14fb3ff9269944864598b79e88b4591d48d883c3927cfcb7d7db43139454b6a6';

function respond(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}

async function readBody(req, limit) {
  if (Number(req.headers['content-length']) > limit) return null;
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function init(pool) {
  await pool.query('CREATE SCHEMA IF NOT EXISTS ccs_recruiter AUTHORIZATION ccs_portfolio_app');
  await pool.query("CREATE TABLE IF NOT EXISTS ccs_recruiter.practice (outlet_id uuid PRIMARY KEY REFERENCES ccs.outlets(id), visitor_hash text NOT NULL, request_id uuid NOT NULL UNIQUE, issued_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL, ended_at timestamptz)");
  await pool.query('CREATE INDEX IF NOT EXISTS practice_recent ON ccs_recruiter.practice (visitor_hash, issued_at)');
}

async function expire(pool) {
  await pool.query("WITH ended AS (UPDATE ccs_recruiter.practice SET ended_at=clock_timestamp() WHERE expires_at<=clock_timestamp() AND ended_at IS NULL RETURNING outlet_id) UPDATE ccs.outlets o SET active=false FROM ended WHERE o.id=ended.outlet_id");
}

async function enroll(pool, visitor, requestId, key) {
  const derive = purpose => createHmac('sha256',key).update(purpose+'|'+requestId).digest('hex');
  const shortId = derive('practice').slice(0,24);
  const credentials = role => ({
    displayName:role.displayName,
    role:role.role,
    username:'ccr.'+shortId+'.'+role.key,
    password:derive(role.key).slice(0,24)+'!Demo',
  });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('ccs-recruiter-enroll',0))");
    const {rows:[previous]} = await db.query('SELECT outlet_id,visitor_hash,expires_at,expires_at>clock_timestamp() AS active FROM ccs_recruiter.practice WHERE request_id=$1',[requestId]);
    if (previous) {
      await db.query('ROLLBACK');
      if (previous.visitor_hash!==visitor || !previous.active) return null;
      return {outlet:previous.outlet_id,accounts:manifest.roles.map(credentials),expiresAt:previous.expires_at};
    }
    const {rows:[quota]} = await db.query("SELECT count(*) FILTER (WHERE issued_at>clock_timestamp()-interval '1 hour') AS hourly, count(*) FILTER (WHERE visitor_hash=$1 AND issued_at>clock_timestamp()-interval '1 hour') AS visitor, count(*) FILTER (WHERE expires_at>clock_timestamp()) AS active FROM ccs_recruiter.practice", [visitor]);
    if (quota.visitor >= 6 || quota.hourly >= 60 || quota.active >= 200) {
      await db.query('ROLLBACK');
      return null;
    }
    const outlet = randomUUID();
    const catalogVersion = randomUUID();
    const catalog = catalogFor({ids:Object.fromEntries(
      ['ingredientCategory','menuCategory',...manifest.ingredients.map(item=>item.key),...manifest.menus.map(item=>item.key)]
        .map(key=>[key,randomUUID()])
    )});
    const accounts = [];
    await db.query('INSERT INTO ccs.outlets (id,name,timezone,cutoff_minutes) VALUES ($1,$2,$3,$4)',
      [outlet, manifest.outletName + ' ' + shortId.slice(0,6).toUpperCase(), manifest.timezone, manifest.cutoffMinutes]);
    let admin;
    for (const role of manifest.roles) {
      const id = randomUUID();
      const account = credentials(role);
      const {username,password} = account;
      await db.query('INSERT INTO ccs.accounts (id,username,display_name,password_hash) VALUES ($1,$2,$3,$4)',
        [id, username, role.displayName, await hashPassword(password)]);
      await db.query('INSERT INTO ccs.memberships (outlet_id,account_id,role) VALUES ($1,$2,$3)',[outlet,id,role.role]);
      accounts.push(account);
      if (role.role === 'ADMIN') admin = id;
    }
    await db.query('INSERT INTO ccs.catalog_versions (id,outlet_id,revision,snapshot,created_by) VALUES ($1,$2,1,$3::jsonb,$4)',
      [catalogVersion,outlet,JSON.stringify(catalog),admin]);
    const {rows:[practice]} = await db.query("INSERT INTO ccs_recruiter.practice (outlet_id,visitor_hash,request_id,expires_at) VALUES ($1,$2,$3,clock_timestamp()+$4::int*interval '1 hour') RETURNING expires_at", [outlet,visitor,requestId,sessionHours]);
    await db.query('COMMIT');
    return {outlet,accounts,expiresAt:practice.expires_at};
  } catch (error) {
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    db.release();
  }
}

async function isActive(pool, username, token) {
  const identity = username ? 'a.username=$1' : 's.token_hash=$1';
  const join = username ? '' : 'JOIN ccs.sessions s ON s.account_id=a.id';
  const {rowCount} = await pool.query(
    'SELECT 1 FROM ccs.accounts a '+join+' JOIN ccs.memberships m ON m.account_id=a.id JOIN ccs_recruiter.practice p ON p.outlet_id=m.outlet_id WHERE '+identity+' AND p.expires_at>clock_timestamp() LIMIT 1',
    [username || digest(token)]
  );
  return rowCount === 1;
}

function proxy(req, res, port, ip, body) {
  const headers = {Host:port===4487?host:'127.0.0.1:'+port};
  for (const header of ['authorization','content-type','content-length','accept']) {
    if (req.headers[header]) headers[header] = req.headers[header];
  }
  if (ip) headers[port===4487?'CF-Connecting-IP':'X-Closing-Demo-Client-IP'] = ip;
  const upstream = request({host:'127.0.0.1',port,path:req.url,method:req.method,headers,timeout:16000}, response=>{
    const result = {...response.headers};
    delete result.connection;
    res.writeHead(response.statusCode,result);
    response.pipe(res);
  });
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>{
    if (res.headersSent) res.destroy();
    else respond(res,502,{error:{code:'SERVICE_UNAVAILABLE'}});
  });
  res.on('close',()=>upstream.destroy());
  if (body === undefined) req.pipe(upstream);
  else upstream.end(body);
}

const [stateDir, apkArg, entryPortArg='45494'] = process.argv.slice(2);
assert(stateDir && apkArg, 'Pass the dedicated recruiter state directory and verified APK path');
const apk = resolve(apkArg);
const entryPort = Number(entryPortArg);
assert(Number.isInteger(entryPort) && entryPort >= 1024 && entryPort <= 65535);
const checksum = createHash('sha256');
for await (const chunk of createReadStream(apk)) checksum.update(chunk);
assert.equal(checksum.digest('hex'),apkDigested);
const apkSize = statSync(apk).size;
const state = await controllerLock(stateDir,()=>initializeDatabase(stateDir,{recruiter:true}));
const pool = appPool(state);
await init(pool);
await expire(pool);
const timer = setInterval(()=>expire(pool).catch(()=>console.error('Practice expiry refresh failed')),30_000);
timer.unref();
const nativeApi = await createApp({
  pool,
  environment:'DEMO',
  issueToken:()=>tokenPrefix+randomBytes(26).toString('hex'),
  onInternalError:({requestId})=>console.error('Practice API error',requestId),
});
await new Promise((done,fail)=>nativeApi.once('error',fail).listen(0,'127.0.0.1',done));
const nativePort = nativeApi.address().port;

const gateway = createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  const sendHtml = (status,markup) => {
    // Keep the Origin on same-origin form POSTs while hiding the URL from external sites.
    res.setHeader('Referrer-Policy','same-origin');
    res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
    res.end(markup);
  };
  try {
    if (req.headers.host!==host) return respond(res,421,{error:{code:'WRONG_HOST'}});
    if (req.headers.origin && req.headers.origin !== origin) return respond(res,403,{error:{code:'WRONG_ORIGIN'}});
    if (!req.url.startsWith('/') || req.url.startsWith('//') || req.url.length>4096 || /%(2f|5c)|\\|\/\.{1,2}(\/|$|\?)/i.test(req.url)) return respond(res,400,{error:{code:'BAD_PATH'}});
    const path = new URL(req.url,origin);
    const locale = path.searchParams.get('lang') === 'en' ? 'en' : 'id';
    const ipHeader = req.headers['cf-connecting-ip'];
    const visitorIp = typeof ipHeader==='string' && isIP(ipHeader) ? ipHeader : '';
    if (path.pathname===apkRoute && ['GET','HEAD'].includes(req.method)) {
      res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Length':apkSize,'Content-Disposition':'attachment; filename="Closing-Count-Demo-0.1.2.apk"'});
      if (req.method==='HEAD') return res.end();
      return await pipeline(createReadStream(apk),res);
    }
    if (path.pathname==='/recruiter' && req.method==='GET') return sendHtml(200,page(locale));
    if (path.pathname==='/recruiter/session' && req.method==='POST') {
      if (req.headers.origin!==origin || !visitorIp || !/^application\/x-www-form-urlencoded(?:;|$)/.test(req.headers['content-type'] || '')) return respond(res,403,{error:{code:'PRACTICE_ORIGIN_REQUIRED'}});
      const body = await readBody(req,1024);
      const requestId = body && new URLSearchParams(body.toString()).get('request');
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId || '')) return respond(res,400,{error:{code:'INVALID_PRACTICE_REQUEST'}});
      const practice = await enroll(pool, digest(state.value.instance+'|'+visitorIp),requestId,state.value.appPassword);
      return sendHtml(practice?201:429,page(locale,practice,!practice));
    }
    if (!['GET','POST','PUT'].includes(req.method) || (path.pathname!=='/api/health'&&!path.pathname.startsWith('/api/v1/'))) return respond(res,404,{error:{code:'NOT_FOUND'}});
    let body;
    let username;
    if (req.method==='POST' && path.pathname==='/api/v1/auth/login') {
      body = await readBody(req,16_384);
      if (!body) return respond(res,413,{error:{code:'BODY_TOO_LARGE'}});
      try {
        const value = JSON.parse(body).username;
        if (typeof value==='string' && accountPattern.test(value.trim().toLowerCase())) username = value.trim().toLowerCase();
      } catch { /* The upstream validates the login request format. */ }
    }
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    if (!username && !token?.startsWith(tokenPrefix)) return proxy(req,res,4487,visitorIp,body);
    if (!await isActive(pool,username,token)) {
      return respond(res,401,{error:{code:'SESSION_REQUIRED',message:'Sesi latihan berakhir atau akun tidak ditemukan.'}});
    }
    if (req.method==='POST' && /\/(?:accounts|team-operations)(?:\/|$)/.test(path.pathname)) {
      return respond(res,403,{error:{code:'DEMO_TEAM_FIXED',message:'Gunakan akun demo yang tersedia.'}});
    }
    return proxy(req,res,nativePort,visitorIp,body);
  } catch (error) {
    if (res.headersSent || res.destroyed) {
      if (!res.destroyed) res.destroy();
    } else {
      console.error('Practice gateway error',error.code || error.name);
      respond(res,503,{error:{code:'SERVICE_UNAVAILABLE'}});
    }
  }
});
gateway.listen(entryPort,'127.0.0.1',()=>console.log('Closing Count recruiter gateway ready'));
for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{
  clearInterval(timer);
  gateway.close(()=>nativeApi.close(()=>pool.end().catch(()=>{})));
});
