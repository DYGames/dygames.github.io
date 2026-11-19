// Shared by print.html (a static two-page resume) and print-portfolio.html
// (selected project details copied from portfolio.html).
async function preparePrintDocument() {
    const button = document.querySelector('#print-button');
    const status = document.querySelector('#print-status');
    const target = document.querySelector('#print-projects');
    try {
        // The phone number is never stored in the site; pass it as ?tel= when exporting a PDF.
        const tel = new URLSearchParams(location.search).get('tel');
        const telNode = document.querySelector('#print-tel');
        if (tel && telNode) {
            telNode.textContent = tel;
            telNode.hidden = false;
        }
        if (target) {
            const response = await fetch('portfolio.html');
            if (!response.ok) throw new Error('Failed to load portfolio.html');
            const page = new DOMParser().parseFromString(await response.text(), 'text/html');
            const sections = document.body.dataset.projects.split(' ').map(id => {
                const section = page.querySelector(`#project-${id}`);
                if (!section) throw new Error(`Missing project: ${id}`);
                return section;
            });
            for (const section of sections) {
                section.querySelectorAll('details').forEach(details => { details.open = true; });
                section.querySelectorAll('img').forEach(img => { img.loading = 'eager'; });
                section.querySelectorAll('video, iframe').forEach(media => media.closest('figure').remove());
            }
            target.replaceChildren(...sections);
            await Promise.all([...target.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
            target.setAttribute('aria-busy', 'false');
        }
        await document.fonts.ready;
        button.disabled = false;
        status.textContent = '문서 준비가 완료되었습니다.';
        button.addEventListener('click', () => window.print());
    } catch (error) {
        if (target) {
            target.replaceChildren();
            target.setAttribute('aria-busy', 'false');
        }
        status.textContent = '문서를 불러오지 못했습니다. 페이지를 새로고침해 다시 시도해 주세요.';
    }
}

preparePrintDocument();
