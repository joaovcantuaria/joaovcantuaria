// ========================================
// CONSENTIMENTO DE COOKIES
// <script src="/cookies.js" data-pixel></script>  -> pagina com Pixel da Meta
// <script src="/cookies.js"></script>             -> so o botao de rever a escolha
// Nada da Meta e carregado antes do "Aceitar". Qualquer elemento com
// data-cookies reabre a pergunta.
// ========================================
(() => {
    const PIXEL = '1637637344613171';
    const CHAVE = 'jvc-cookies';
    const VALIDADE = 180 * 24 * 60 * 60 * 1000; // pergunta de novo depois de 6 meses
    const temPixel = document.currentScript.hasAttribute('data-pixel');

    const ler = () => {
        try {
            const c = JSON.parse(localStorage.getItem(CHAVE));
            return c && Date.now() - c.em < VALIDADE ? c.escolha : null;
        } catch { return null; }
    };
    const gravar = (escolha) => { try { localStorage.setItem(CHAVE, JSON.stringify({ escolha, em: Date.now() })); } catch { /* aba anonima: vale so nesta visita */ } };

    // Ate a pessoa decidir, os eventos esperam aqui. Se ela recusar, sao descartados.
    let fila = [], ligado = false;
    if (temPixel) window.fbq = (...evento) => { fila.push(evento); };

    function ligarPixel() {
        if (!temPixel || ligado) return;
        ligado = true;
        const n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
        window._fbq = n;
        n.push = n;
        n.loaded = true;
        n.version = '2.0';
        n.queue = [];
        const s = document.createElement('script');
        s.async = true;
        s.src = 'https://connect.facebook.net/en_US/fbevents.js';
        document.head.appendChild(s);
        n('init', PIXEL);
        n('track', 'PageView');
        fila.forEach(e => n(...e));
        fila = [];
    }

    function desligarPixel() {
        fila = [];
        if (temPixel) window.fbq = () => {};
        const dominio = location.hostname.split('.').slice(-2).join('.');
        for (const nome of ['_fbp', '_fbc']) for (const d of ['', `; domain=.${dominio}`]) document.cookie = `${nome}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d}`;
        if (ligado) location.reload(); // o script ja carregado so sai recarregando
    }

    function decidir(escolha) {
        gravar(escolha);
        document.getElementById('jvc-cookies')?.remove();
        escolha === 'aceito' ? ligarPixel() : desligarPixel();
    }

    function perguntar() {
        if (document.getElementById('jvc-cookies')) return;
        const el = document.createElement('section');
        el.id = 'jvc-cookies';
        el.setAttribute('aria-label', 'Aviso de cookies');
        el.innerHTML = `<style>
            #jvc-cookies { position: fixed; left: 50%; bottom: max(12px, env(safe-area-inset-bottom)); z-index: 2147483000; transform: translateX(-50%); width: min(620px, calc(100vw - 24px)); display: flex; align-items: center; gap: 12px 20px; padding: 16px 18px; border-radius: 16px; background: #fff; color: #15130C; box-shadow: 0 10px 40px rgba(0,0,0,.35); font: 400 15px/1.45 Archivo, 'DM Sans', system-ui, sans-serif; text-align: left; letter-spacing: 0; text-transform: none; }
            #jvc-cookies p { flex: 1; margin: 0; color: inherit; font-size: 15px; }
            #jvc-cookies a { color: inherit; text-decoration: underline; }
            #jvc-cookies div { display: flex; gap: 8px; flex: none; }
            #jvc-cookies button { flex: 1; min-height: 44px; min-width: 104px; padding: 0 18px; border: 2px solid #15130C; border-radius: 10px; background: #fff; color: #15130C; font: 700 15px/1 inherit; font-family: inherit; cursor: pointer; }
            #jvc-cookies button:last-child { background: #15130C; color: #fff; }
            #jvc-cookies button:focus-visible { outline: 3px solid #FFC900; outline-offset: 2px; }
            @media (max-width: 560px) { #jvc-cookies { flex-direction: column; align-items: stretch; } }
        </style>
        <p>Usamos cookies da Meta para medir nossos anúncios. Você decide, e o site funciona igual. <a href="/privacidade/#cookies">Saiba mais</a></p>
        <div><button type="button">Recusar</button><button type="button">Aceitar</button></div>`;
        const [nao, sim] = el.querySelectorAll('button');
        nao.onclick = () => decidir('recusado');
        sim.onclick = () => decidir('aceito');
        document.body.appendChild(el);
    }

    const escolha = ler();
    if (escolha === 'aceito') ligarPixel();
    if (escolha === 'recusado' && temPixel) { fila = []; window.fbq = () => {}; }

    const pronto = () => {
        if (temPixel && !escolha) perguntar();
        document.addEventListener('click', (e) => {
            if (!e.target.closest('[data-cookies]')) return;
            e.preventDefault();
            perguntar();
        });
    };
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', pronto) : pronto();
})();
