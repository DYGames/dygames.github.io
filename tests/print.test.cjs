const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Runs js/print.js against a stub DOM: once as the static resume, once as the portfolio
// assembled from portfolio.html, and once with a failed fetch.
async function check({projects, ok = true, tel = null}) {
    const button = {disabled: true, addEventListener(event, handler) { this[event] = handler; }};
    const status = {};
    const telNode = {hidden: true};
    const target = projects && {
        replaceChildren(...children) { this.children = children; },
        querySelectorAll: () => [{decode: async () => { throw new Error('Missing image'); }}],
        setAttribute(name, value) { this[name] = value; }
    };
    const removed = [];
    const section = id => ({
        id,
        querySelectorAll(selector) {
            if (selector === 'details') return [this.details = {}];
            if (selector === 'img') return [this.img = {}];
            return [{closest: () => ({remove() { removed.push(id); }})}];
        }
    });
    let printed = 0;
    const context = vm.createContext({
        URLSearchParams,
        location: {search: tel ? `?tel=${encodeURIComponent(tel)}` : ''},
        document: {
            body: {dataset: {projects}},
            fonts: {ready: Promise.resolve()},
            querySelector: selector => ({'#print-button': button, '#print-status': status, '#print-projects': target, '#print-tel': telNode})[selector]
        },
        DOMParser: class { parseFromString() { return {querySelector: selector => selector === '#project-missing' ? null : section(selector)}; } },
        fetch: async () => ({ok, text: async () => ''}),
        window: {print() { printed++; }}
    });
    const source = fs.readFileSync('js/print.js', 'utf8').replace(/preparePrintDocument\(\);\s*$/, '');
    vm.runInContext(source, context);
    await context.preparePrintDocument();
    return {button, status, telNode, target, removed, print: () => { button.click(); return printed; }};
}

(async () => {
    const resume = await check({tel: '000-0000-0000'});
    assert.equal(resume.button.disabled, false);
    assert.equal(resume.telNode.textContent, '000-0000-0000');
    assert.equal(resume.telNode.hidden, false);
    assert.equal(resume.print(), 1);

    const noTel = await check({});
    assert.equal(noTel.telNode.hidden, true);

    const portfolio = await check({projects: 'a b'});
    assert.deepEqual(portfolio.target.children.map(section => section.id), ['#project-a', '#project-b']);
    assert.ok(portfolio.target.children.every(section => section.details.open && section.img.loading === 'eager'));
    assert.equal(portfolio.removed.length, 2);
    assert.equal(portfolio.target['aria-busy'], 'false');
    assert.equal(portfolio.button.disabled, false);

    for (const failure of [{projects: 'a', ok: false}, {projects: 'missing'}]) {
        const failed = await check(failure);
        assert.equal(failed.button.disabled, true);
        assert.equal(failed.target.children.length, 0);
        assert.match(failed.status.textContent, /불러오지 못했습니다/);
    }

    // The static resume must not carry the phone number or web-only navigation.
    const html = fs.readFileSync('print.html', 'utf8');
    assert.doesNotMatch(html, /010-\d{4}-\d{4}|experience-link/);
    const compact = fs.readFileSync('print-compact.html', 'utf8');
    assert.match(html, /href="print-compact\.html"/);
    assert.match(compact, /resume-compact/);
    assert.doesNotMatch(compact, /class="chips"|<h2>기술<\/h2>/);
    console.log('Passed: resume readiness and phone injection, portfolio assembly, and load failures.');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
