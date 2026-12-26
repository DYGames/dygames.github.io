const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {execFile} = require('node:child_process');

// Opens every public page in headless Chrome at phone, tablet, and desktop widths
// and fails when the page itself scrolls sideways. Set CHROME_PATH if Chrome is elsewhere.
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
    .find(file => file && fs.existsSync(file));
const root = path.resolve(__dirname, '..');
const widths = [320, 360, 390, 768, 1280];
const article = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8').match(/article\.html\?[^<]+/)[0].replaceAll('&amp;', '&');
const pages = ['index.html', 'about.html', 'resume.html', 'portfolio.html', 'articles.html', article, 'print.html', 'print-compact.html', 'print-portfolio.html', '404.html', 'a/b/c'];
const types = {'.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml'};

// Runs in the browser: each page gets one iframe per width, measured after it settles.
async function measure(page, widths) {
    const results = await Promise.all(widths.map(async width => {
        const frame = document.createElement('iframe');
        frame.style.cssText = `width:${width}px;height:900px;border:0`;
        frame.src = page;
        document.body.append(frame);
        await new Promise(resolve => setTimeout(resolve, 6000));
        const doc = frame.contentDocument;
        doc.querySelectorAll('details').forEach(node => { node.open = true; });
        const wide = [...doc.querySelectorAll('body *')].filter(node => node.getBoundingClientRect().right > width + 1);
        return {width, scrollWidth: doc.documentElement.scrollWidth, height: doc.body.scrollHeight, title: doc.title, wide: wide.slice(0, 5).map(node => `${node.tagName}.${node.getAttribute('class') || ''}`)};
    }));
    document.body.textContent = `RESULT${encodeURIComponent(JSON.stringify(results))}END`;
}

function open(url, profile) {
    const args = ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${profile}`, '--virtual-time-budget=12000', '--dump-dom', url];
    return new Promise((resolve, reject) => execFile(chrome, args, {timeout: 45000, maxBuffer: 1e8}, (error, stdout) => {
        const match = stdout.match(/RESULT([^<]*?)END/);
        match ? resolve(JSON.parse(decodeURIComponent(match[1]))) : reject(error || new Error(`No measurement: ${url}`));
    }));
}

(async () => {
    if (!chrome) return console.log('SKIPPED: Chrome not found, horizontal overflow was not checked.');
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'overflow-'));
    const server = http.createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost');
        if (url.pathname === '/measure') {
            response.setHeader('Content-Type', types['.html']);
            return response.end(`<!doctype html><body><script>(${measure})(${JSON.stringify(url.searchParams.get('page'))}, ${JSON.stringify(widths)})</script>`);
        }
        let file = path.join(root, decodeURIComponent(url.pathname));
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
            response.statusCode = 404;
            file = path.join(root, '404.html'); // As GitHub Pages does
        }
        response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
        fs.createReadStream(file).pipe(response);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const problems = [];
    try {
        const queue = [...pages];
        await Promise.all([1, 2, 3].map(async id => {
            for (let page; (page = queue.shift());) {
                const results = await open(`http://127.0.0.1:${server.address().port}/measure?page=${encodeURIComponent('/' + page)}`, path.join(temp, String(id)));
                for (const result of results) {
                    if (process.env.VERBOSE) console.log(page, JSON.stringify(result));
                    if (!result.height) problems.push(`${page} at ${result.width}px did not render`);
                    if (result.scrollWidth > result.width) problems.push(`${page} at ${result.width}px is ${result.scrollWidth}px wide: ${result.wide.join(', ')}`);
                }
            }
        }));
    } finally {
        server.close();
        server.closeAllConnections();
        fs.rmSync(temp, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
    }
    assert.deepEqual(problems, []);
    console.log(`Passed: no sideways scrolling on ${pages.length} pages at ${widths.join(', ')}px.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
