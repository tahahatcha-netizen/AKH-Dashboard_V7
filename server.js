const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const siteRoot = fs.existsSync(path.join(__dirname, 'dist', 'index.html'))
  ? path.join(__dirname, 'dist')
  : __dirname;
const localLogbookPath = path.join(__dirname, 'AKH Logbuch_2026 - Logbuch.csv');

const server = http.createServer((req, res) => {
  const requestPath = new URL(req.url, 'http://localhost').pathname;
  const remoteAddress = req.socket.remoteAddress;
  const isLoopbackRequest = remoteAddress === '127.0.0.1' ||
    remoteAddress === '::1' ||
    remoteAddress === '::ffff:127.0.0.1';

  if (requestPath === '/api/speckle-artifact') {
    if (!isLoopbackRequest) {
      res.writeHead(403);
      res.end('Speckle artifact proxy is only available to localhost.');
      return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' });
      res.end('Method not allowed.');
      return;
    }

    const targetValue = new URL(req.url, 'http://localhost').searchParams.get('url');
    let targetUrl;
    try {
      targetUrl = new URL(targetValue);
    } catch {
      res.writeHead(400);
      res.end('A valid Speckle artifact URL is required.');
      return;
    }

    if (
      targetUrl.protocol !== 'https:' ||
      targetUrl.hostname !== 'ams3.digitaloceanspaces.com' ||
      targetUrl.port ||
      targetUrl.username ||
      targetUrl.password ||
      !targetUrl.pathname.startsWith('/speckle-xyz-release/workspaces/') ||
      !targetUrl.searchParams.has('X-Amz-Signature')
    ) {
      res.writeHead(403);
      res.end('Only signed Speckle workspace artifacts can be proxied.');
      return;
    }

    const upstream = https.get(targetUrl, (upstreamResponse) => {
      const headers = { 'Cache-Control': 'private, no-store' };
      for (const header of ['content-type', 'content-length', 'etag', 'last-modified']) {
        if (upstreamResponse.headers[header]) headers[header] = upstreamResponse.headers[header];
      }
      res.writeHead(upstreamResponse.statusCode || 502, headers);
      upstreamResponse.pipe(res);
    });
    upstream.on('error', (error) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Speckle artifact request failed: ${error.message}`);
      } else {
        res.destroy(error);
      }
    });
    res.on('close', () => {
      if (!res.writableEnded) upstream.destroy();
    });
    return;
  }

  const isLocalLogbookRequest = requestPath === '/AKH%20Logbuch_2026%20-%20Logbuch.csv';
  if (isLocalLogbookRequest && !isLoopbackRequest) {
    res.writeHead(403);
    res.end('This local logbook is only available to localhost.');
    return;
  }

  const relativePath = requestPath === '/' ? 'index.html' : requestPath.replace(/^\/+/, '');
  const filePath = isLocalLogbookRequest
    ? localLogbookPath
    : path.resolve(siteRoot, relativePath);
  if (!isLocalLogbookRequest && filePath !== siteRoot && !filePath.startsWith(siteRoot + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const extname = path.extname(filePath);
  let contentType = 'text/html';
  switch (extname) {
    case '.js': contentType = 'text/javascript'; break;
    case '.css': contentType = 'text/css'; break;
    case '.json': contentType = 'application/json'; break;
    case '.png': contentType = 'image/png'; break;
    case '.jpg': contentType = 'image/jpg'; break;
    case '.csv': contentType = 'text/csv'; break;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      if(error.code == 'ENOENT') {
        res.writeHead(404);
        res.end('Not found');
      } else {
        res.writeHead(500);
        res.end('Server error: ' + error.code);
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content, 'utf-8');
    }
  });
});

server.listen(8080, () => {
  console.log('Server running at http://localhost:8080/');
});
