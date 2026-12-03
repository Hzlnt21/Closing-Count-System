import {isIP} from 'node:net';
import {ApiError} from './errors.mjs';

export function loginAddress(req,environment) {
  const peer=req.socket.remoteAddress;
  if(environment!=='DEMO'||peer!=='127.0.0.1')return peer;
  const visitor=req.headers['x-closing-demo-client-ip'];
  if(typeof visitor!=='string'||visitor.includes('%'))return peer;
  const family=isIP(visitor);
  if(family===4)return visitor;
  if(family===6)return new URL(`http://[${visitor}]`).hostname;
  return peer;
}

export class LoginLimiter {
  constructor({now=Date.now}={}) { this.now=now; this.buckets=new Map(); }
  consume(key,limit) {
    const now=this.now();
    for(const [k,v] of this.buckets) if(v.expires<=now) this.buckets.delete(k);
    let bucket=this.buckets.get(key);
    if(!bucket) {
      if(this.buckets.size>=5000) throw new ApiError(429,'LOGIN_RATE_LIMITED','Terlalu banyak percobaan. Coba lagi nanti.');
      bucket={count:0,expires:now+60000};this.buckets.set(key,bucket);
    }
    if(++bucket.count>limit) throw new ApiError(429,'LOGIN_RATE_LIMITED','Terlalu banyak percobaan. Coba lagi nanti.');
  }
}
