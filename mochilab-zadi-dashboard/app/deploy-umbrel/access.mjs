import {createRemoteJWKSet,jwtVerify} from 'jose';

const accessIssuerPattern=/^https:\/\/[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/i;

export function resolveAuthConfig(env=process.env) {
  const bind=env.ZADI_BIND??'127.0.0.1';
  const prod=env.NODE_ENV==='production'||env.ZADI_ENV==='production';
  const bypass=env.ZADI_INSECURE_LOCAL_TEST_BYPASS==='1';
  const issuer=env.ZADI_ACCESS_ISSUER?.trim()??'';
  const audience=env.ZADI_ACCESS_AUDIENCE?.trim()??'';
  const ownerEmail=env.ZADI_OWNER_EMAIL?.trim()??'';
  const appHost=env.ZADI_APP_HOST?.trim()??'';
  const testJwksUrl=env.ZADI_TEST_JWKS_URL?.trim()??'';

  if(bypass) {
    if(prod) throw new Error('Refusing ZADI_INSECURE_LOCAL_TEST_BYPASS in production');
    if(bind!=='127.0.0.1') throw new Error('Refusing ZADI_INSECURE_LOCAL_TEST_BYPASS on non-loopback bind');
    if(issuer||audience||ownerEmail||appHost) {
      throw new Error('Refusing ZADI_INSECURE_LOCAL_TEST_BYPASS when Access config is present');
    }
    return {mode:'insecure-local-test',bind,appHost:'127.0.0.1'};
  }

  if(!issuer||!audience||!ownerEmail||!appHost) {
    throw new Error('ZADI_ACCESS_ISSUER, ZADI_ACCESS_AUDIENCE, ZADI_OWNER_EMAIL, and ZADI_APP_HOST are required');
  }
  if(!accessIssuerPattern.test(issuer)) {
    throw new Error('ZADI_ACCESS_ISSUER must be https://<team>.cloudflareaccess.com');
  }
  if(testJwksUrl) {
    if(prod) throw new Error('Refusing ZADI_TEST_JWKS_URL in production');
    let parsed;
    try { parsed=new URL(testJwksUrl); } catch { throw new Error('Invalid ZADI_TEST_JWKS_URL'); }
    if(!['127.0.0.1','localhost'].includes(parsed.hostname)) {
      throw new Error('ZADI_TEST_JWKS_URL must be loopback');
    }
  }
  return {mode:'access',bind,issuer,audience,ownerEmail:ownerEmail.toLowerCase(),appHost:appHost.toLowerCase(),testJwksUrl};
}

export function createAccessVerifier(config) {
  if(config.mode==='insecure-local-test') {
    return async req=>{
      const host=(req.headers.host??'').split(':')[0].toLowerCase();
      return host==='127.0.0.1'||host==='localhost';
    };
  }
  const jwksUrl=config.testJwksUrl?new URL(config.testJwksUrl):new URL('/cdn-cgi/access/certs',config.issuer);
  const keys=createRemoteJWKSet(jwksUrl,{timeoutDuration:3000});
  return async req=>{
    const host=(req.headers.host??'').split(':')[0].toLowerCase();
    if(host!==config.appHost) return false;
    const raw=req.headers['cf-access-jwt-assertion'];
    const token=Array.isArray(raw)?raw[0]:raw;
    if(!token||token.length>8192) return false;
    try {
      const {payload}=await jwtVerify(token,keys,{
        algorithms:['RS256'],
        issuer:config.issuer,
        audience:config.audience,
        requiredClaims:['iss','aud','exp','email','type']
      });
      return payload.type==='app'&&typeof payload.email==='string'&&payload.email.toLowerCase()===config.ownerEmail;
    } catch {
      return false;
    }
  };
}
