// ========================================
// MARCA D'AGUA
// Desenha a marca direto nos pixels e edita o modelo com previa ao vivo.
// O mesmo codigo serve para a previa e para o envio: o que se ve e o que sai.
// Usa supabase, esc, showToast e openModal do painel.
// ========================================

const MARCA_PADRAO = {
    modo: 'texto',            // texto | logo | ambos
    texto: 'JOÃO V. CANTUÁRIA',
    subtexto: 'PROIBIDA A REPRODUÇÃO',
    logo: '',                 // imagem em data URL
    padrao: 'mosaico',        // mosaico | central | reforcado (os dois)
    cor: 'auto',              // auto (branco com contorno) | branco | preto | amarelo
    opacidade: 38,            // %
    tamanho: 26,              // % da largura da foto
    angulo: -28,              // graus
    espaco: 28,               // % do tamanho da marca
    variar: true,             // muda a posicao em cada foto
    resolucao: 1000,          // maior lado da previa, em px
    qualidade: 62             // compressao, em %
};

const normalizarMarca = (c) => ({ ...MARCA_PADRAO, ...(c || {}) });

// Numeros pseudoaleatorios repetiveis por foto
function marcaSorteio(semente) {
    let h = 2166136261;
    for (const ch of String(semente)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return () => {
        h = Math.imul(h ^ (h >>> 15), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
}

function marcaCarregarLogo(cfg) {
    if (!cfg.logo || cfg.modo === 'texto') return Promise.resolve(null);
    return new Promise((ok) => {
        const img = new Image();
        img.onload = () => ok(img);
        img.onerror = () => ok(null);
        img.src = cfg.logo;
    });
}

// Um carimbo (texto e/ou logo) desenhado uma vez e repetido na foto
function marcaCarimbo(cfg, logo, largura) {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const usaTexto = cfg.modo !== 'logo' || !logo;
    const usaLogo = cfg.modo !== 'texto' && logo;
    const fonte = (px, peso) => `${peso} ${px}px "Archivo", "Arial Black", Arial, sans-serif`;

    let px = 100;
    const titulo = usaTexto ? (cfg.texto || 'PROVA').trim() : '';
    const sub = usaTexto ? (cfg.subtexto || '').trim() : '';
    if (titulo) {
        ctx.font = fonte(100, 900);
        px = Math.max(8, 100 * largura / Math.max(1, ctx.measureText(titulo).width));
        px = Math.min(px, largura * 0.45);
    }
    const pxSub = Math.max(6, px * 0.42);
    const logoL = usaLogo ? largura * (usaTexto ? 0.5 : 1) : 0;
    const logoA = usaLogo ? logoL * (logo.naturalHeight / Math.max(1, logo.naturalWidth)) : 0;
    const folga = Math.max(3, px * 0.18);

    c.width = Math.ceil(largura + folga * 2);
    c.height = Math.ceil(folga * 2 + logoA + (usaLogo && titulo ? folga : 0) + (titulo ? px * 1.05 : 0) + (sub ? pxSub * 1.35 : 0));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';

    let y = folga;
    if (usaLogo) {
        ctx.drawImage(logo, (c.width - logoL) / 2, y, logoL, logoA);
        y += logoA + folga;
    }
    const cores = {
        auto: ['#ffffff', 'rgba(0,0,0,0.75)'], branco: ['#ffffff', null],
        preto: ['#000000', null], amarelo: ['#FFC800', 'rgba(0,0,0,0.6)']
    }[cfg.cor] || ['#ffffff', null];
    const escrever = (t, tam, peso) => {
        ctx.font = fonte(tam, peso);
        if (cores[1]) { ctx.strokeStyle = cores[1]; ctx.lineWidth = Math.max(1, tam * 0.07); ctx.strokeText(t, c.width / 2, y, largura); }
        ctx.fillStyle = cores[0];
        ctx.fillText(t, c.width / 2, y, largura);
    };
    if (titulo) { escrever(titulo, px, 900); y += px * 1.05; }
    if (sub) escrever(sub, pxSub, 700);
    return c;
}

// Aplica a marca num canvas ja com a foto desenhada
function desenharMarca(ctx, w, h, config, logo, semente) {
    const cfg = normalizarMarca(config);
    const sorteio = marcaSorteio(semente || 'previa');
    const solta = cfg.variar ? 1 : 0;
    const largura = Math.max(40, Math.max(w, h) * cfg.tamanho / 100);
    const carimbo = marcaCarimbo(cfg, logo, largura);

    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0.02, cfg.opacidade / 100));

    if (cfg.padrao !== 'central') {
        const passoX = carimbo.width * (1 + cfg.espaco / 100);
        const passoY = carimbo.height * (1 + cfg.espaco / 60);
        const ang = (cfg.angulo + solta * (sorteio() - 0.5) * 8) * Math.PI / 180;
        const alcance = Math.hypot(w, h) / 2 + Math.max(passoX, passoY);
        ctx.save();
        ctx.translate(w / 2 + solta * (sorteio() - 0.5) * passoX, h / 2 + solta * (sorteio() - 0.5) * passoY);
        ctx.rotate(ang);
        let linha = 0;
        for (let y = -alcance - passoY; y < alcance + passoY; y += passoY, linha++) {
            const desloca = (linha % 2) * passoX / 2;
            for (let x = -alcance - passoX + desloca; x < alcance + passoX; x += passoX) {
                ctx.drawImage(carimbo, x + solta * (sorteio() - 0.5) * passoX * 0.12, y + solta * (sorteio() - 0.5) * passoY * 0.12);
            }
        }
        ctx.restore();
    }
    if (cfg.padrao !== 'mosaico') {
        const grande = marcaCarimbo(cfg, logo, w * 0.78);
        ctx.translate(w / 2 + solta * (sorteio() - 0.5) * w * 0.05, h / 2 + solta * (sorteio() - 0.5) * h * 0.05);
        ctx.rotate((cfg.angulo + solta * (sorteio() - 0.5) * 6) * Math.PI / 180);
        ctx.drawImage(grande, -grande.width / 2, -grande.height / 2);
    }
    ctx.restore();
}

// Reduz a foto e grava a marca nos pixels. Devolve canvas pronto.
function marcaAplicar(fonte, larguraOriginal, alturaOriginal, maiorLado, cfg, logo, semente) {
    const escala = Math.min(1, maiorLado / Math.max(larguraOriginal, alturaOriginal));
    const w = Math.max(1, Math.round(larguraOriginal * escala));
    const h = Math.max(1, Math.round(alturaOriginal * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fonte, 0, 0, w, h);
    desenharMarca(ctx, w, h, cfg, logo, semente);
    return canvas;
}

// Quanto a marca atrapalha quem tentar remover (0 a 100)
function marcaForca(config) {
    const c = normalizarMarca(config);
    let p = Math.min(40, c.opacidade * 0.9);
    p += c.padrao === 'reforcado' ? 24 : c.padrao === 'mosaico' ? 20 : 4;
    p += c.padrao === 'central' ? 0 : Math.max(0, 16 - c.espaco * 0.16);
    p += c.variar ? 10 : 0;
    p += c.resolucao <= 1000 ? 10 : c.resolucao <= 1300 ? 6 : 1;
    // Marca quase invisivel nao protege, por mais repetida que seja
    return Math.round(Math.min(100, p) * (0.35 + 0.65 * Math.min(1, c.opacidade / 32)));
}

// ----------------------------------------
// Configuracao padrao (tabela gal_marca)
// ----------------------------------------
async function marcaCarregarPadrao() {
    const { data, error } = await supabase.from('gal_marca').select('config').eq('id', 1).maybeSingle();
    if (error) throw error;
    return normalizarMarca(data?.config);
}

// ----------------------------------------
// EDITOR
// ----------------------------------------
const marcaEditor = { cfg: null, foto: null, logo: null, quadro: 0, aoSalvar: null };

const MARCA_CONTROLES = [
    ['opacidade', 'Opacidade', 10, 90, 1, '%'],
    ['tamanho', 'Tamanho', 8, 70, 1, '%'],
    ['espaco', 'Espaço entre marcas', 0, 150, 1, '%'],
    ['angulo', 'Inclinação', -90, 90, 1, '°'],
    ['resolucao', 'Tamanho da prova enviada', 600, 1600, 50, ' px'],
    ['qualidade', 'Qualidade da prova', 40, 85, 1, '%']
];

async function abrirEditorMarca(opcoes = {}) {
    try {
        marcaEditor.cfg = normalizarMarca(opcoes.config || await marcaCarregarPadrao());
    } catch (e) {
        showToast(erroAmigavel(e), 'error');
        return;
    }
    marcaEditor.aoSalvar = opcoes.aoSalvar || null;
    marcaEditor.album = opcoes.album || null; // { titulo, salvar }: muda so a marca desse album
    const c = marcaEditor.cfg;
    const opcao = (v, rotulo, atual) => `<option value="${v}" ${v === atual ? 'selected' : ''}>${rotulo}</option>`;
    const doAlbum = marcaEditor.album;
    openModal(doAlbum ? `Marca d’água de “${doAlbum.titulo}”` : 'Marca d’água', `
        <div class="marca-editor">
            <div class="marca-previa">
                <div class="marca-tela"><canvas id="marcaCanvas"></canvas></div>
                <div class="marca-previa-acoes">
                    <button type="button" class="btn-cancel" id="marcaTrocarFoto"><i class="fas fa-image"></i> Testar com outra foto</button>
                    <button type="button" class="btn-cancel" id="marcaComparar" title="Segure para ver sem a marca"><i class="fas fa-eye"></i> Segure para ver sem marca</button>
                    <input type="file" id="marcaFotoInput" accept="image/jpeg,image/png,image/webp" hidden>
                </div>
                <div class="marca-forca">
                    <div><b>Resistência contra remoção</b><span id="marcaForcaTexto"></span></div>
                    <div class="barra"><i id="marcaForcaBarra"></i></div>
                </div>
            </div>
            <form class="marca-controles modal-form" id="marcaForm">
                <div class="form-group"><label for="marcaModo">O que aparece</label>
                    <select id="marcaModo" data-campo="modo">${opcao('texto', 'Texto', c.modo)}${opcao('logo', 'Logo', c.modo)}${opcao('ambos', 'Logo e texto', c.modo)}</select></div>
                <div class="form-group" data-se="texto"><label for="marcaTexto">Texto principal</label>
                    <input type="text" id="marcaTexto" data-campo="texto" maxlength="60" value="${esc(c.texto)}"></div>
                <div class="form-group" data-se="texto"><label for="marcaSub">Segunda linha (opcional)</label>
                    <input type="text" id="marcaSub" data-campo="subtexto" maxlength="60" value="${esc(c.subtexto)}"></div>
                <div class="form-group" data-se="logo"><label>Logo (PNG com fundo transparente)</label>
                    <button type="button" class="btn-cancel" id="marcaLogoBtn"><i class="fas fa-upload"></i> <span>${c.logo ? 'Trocar logo' : 'Enviar logo'}</span></button>
                    <input type="file" id="marcaLogoInput" accept="image/png,image/webp,image/jpeg" hidden></div>
                <div class="form-row">
                    <div class="form-group"><label for="marcaPadrao">Distribuição</label>
                        <select id="marcaPadrao" data-campo="padrao">${opcao('mosaico', 'Mosaico', c.padrao)}${opcao('reforcado', 'Mosaico + central', c.padrao)}${opcao('central', 'Só central', c.padrao)}</select></div>
                    <div class="form-group" data-se="texto"><label for="marcaCor">Cor do texto</label>
                        <select id="marcaCor" data-campo="cor">${opcao('auto', 'Branco com contorno', c.cor)}${opcao('branco', 'Branco', c.cor)}${opcao('preto', 'Preto', c.cor)}${opcao('amarelo', 'Amarelo', c.cor)}</select></div>
                </div>
                ${MARCA_CONTROLES.map(([k, rotulo, min, max, passo, un]) => `
                <div class="form-group controle"><label for="marca_${k}">${rotulo} <output id="marca_${k}_v">${c[k]}${un}</output></label>
                    <input type="range" id="marca_${k}" data-campo="${k}" data-un="${un}" min="${min}" max="${max}" step="${passo}" value="${c[k]}"></div>`).join('')}
                <label class="chave"><input type="checkbox" data-campo="variar" ${c.variar ? 'checked' : ''}><i></i>
                    <span><b>Posição diferente em cada foto</b><small>Impede comparar várias fotos para descobrir e apagar a marca.</small></span></label>
                ${doAlbum ? `<label class="chave"><input type="checkbox" id="marcaProximos"><i></i>
                    <span><b>Usar também nos próximos álbuns</b><small>Os outros álbuns que já subiram não mudam.</small></span></label>
                <p class="dica"><i class="fas fa-circle-info"></i> No próximo passo você escolhe de novo as mesmas fotos no computador. Link, senha, escolhas e observações continuam iguais.</p>`
                : `<p class="dica"><i class="fas fa-circle-info"></i> Mudanças aqui valem para os próximos álbuns. Para mudar um que já subiu, abra o álbum e use <b>Trocar marca</b>.</p>`}
                <div class="form-actions">
                    <button type="button" class="btn-cancel" id="marcaRestaurar">Restaurar padrão</button>
                    <button type="submit" class="btn-submit">${doAlbum ? 'Continuar' : 'Salvar marca'}</button>
                </div>
            </form>
        </div>`, { largura: 'xl' });

    const form = document.getElementById('marcaForm');
    const aplicar = (campo) => {
        const k = campo.dataset.campo;
        if (!k) return;
        c[k] = campo.type === 'checkbox' ? campo.checked : campo.type === 'range' ? Number(campo.value) : campo.value;
        const saida = document.getElementById(`marca_${k}_v`);
        if (saida) saida.textContent = campo.value + campo.dataset.un;
        marcaAtualizar();
    };
    form.addEventListener('input', (e) => aplicar(e.target));
    form.addEventListener('submit', marcaSalvar);
    document.getElementById('marcaRestaurar').addEventListener('click', () => abrirEditorMarca({ config: { ...MARCA_PADRAO, logo: c.logo }, aoSalvar: marcaEditor.aoSalvar, album: marcaEditor.album }));

    const inFoto = document.getElementById('marcaFotoInput'), inLogo = document.getElementById('marcaLogoInput');
    document.getElementById('marcaTrocarFoto').addEventListener('click', () => inFoto.click());
    inFoto.addEventListener('change', async () => {
        if (!inFoto.files[0]) return;
        try { marcaEditor.foto = await createImageBitmap(inFoto.files[0]); marcaAtualizar(); }
        catch { showToast('Não consegui abrir essa foto.', 'error'); }
    });
    document.getElementById('marcaLogoBtn').addEventListener('click', () => inLogo.click());
    inLogo.addEventListener('change', () => marcaReceberLogo(inLogo.files[0]));

    const comparar = document.getElementById('marcaComparar');
    const semMarca = (v) => (e) => { e.preventDefault(); marcaEditor.oculta = v; marcaDesenharPrevia(); };
    comparar.addEventListener('pointerdown', semMarca(true));
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => comparar.addEventListener(ev, semMarca(false)));

    marcaEditor.oculta = false;
    marcaEditor.logo = await marcaCarregarLogo({ ...c, modo: 'logo' });
    if (!marcaEditor.foto) {
        const res = await fetch('/blackfriday/img/ensaio-01-900.webp').catch(() => null);
        if (res?.ok) marcaEditor.foto = await createImageBitmap(await res.blob());
    }
    await document.fonts?.load('900 40px Archivo').catch(() => {});
    marcaAtualizar();
}

async function marcaReceberLogo(file) {
    if (!file) return;
    try {
        const bmp = await createImageBitmap(file);
        const e = Math.min(1, 700 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * e);
        c.height = Math.round(bmp.height * e);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        marcaEditor.cfg.logo = c.toDataURL('image/png');
        marcaEditor.logo = await marcaCarregarLogo({ ...marcaEditor.cfg, modo: 'logo' });
        document.querySelector('#marcaLogoBtn span').textContent = 'Trocar logo';
        modalMarcarAlterado();
        marcaAtualizar();
    } catch { showToast('Não consegui abrir esse logo.', 'error'); }
}

function marcaAtualizar() {
    const c = marcaEditor.cfg;
    document.querySelectorAll('#marcaForm [data-se]').forEach(el => {
        el.hidden = el.dataset.se === 'logo' ? c.modo === 'texto' : c.modo === 'logo';
    });
    const f = marcaForca(c);
    const [nome, classe] = f >= 75 ? ['Forte', 'forte'] : f >= 55 ? ['Média', 'media'] : ['Fraca', 'fraca'];
    document.getElementById('marcaForcaTexto').textContent = nome;
    const barra = document.getElementById('marcaForcaBarra');
    barra.style.width = f + '%';
    barra.className = classe;
    cancelAnimationFrame(marcaEditor.quadro);
    marcaEditor.quadro = requestAnimationFrame(marcaDesenharPrevia);
}

function marcaDesenharPrevia() {
    const canvas = document.getElementById('marcaCanvas');
    const foto = marcaEditor.foto;
    if (!canvas || !foto) return;
    const c = marcaEditor.cfg;
    const pronta = marcaEditor.oculta
        ? (() => { const e = Math.min(1, c.resolucao / Math.max(foto.width, foto.height)); const t = document.createElement('canvas'); t.width = foto.width * e; t.height = foto.height * e; t.getContext('2d').drawImage(foto, 0, 0, t.width, t.height); return t; })()
        : marcaAplicar(foto, foto.width, foto.height, c.resolucao, c, c.modo === 'texto' ? null : marcaEditor.logo, 'previa');
    canvas.width = pronta.width;
    canvas.height = pronta.height;
    canvas.getContext('2d').drawImage(pronta, 0, 0);
}

async function marcaSalvar(e) {
    e.preventDefault();
    const c = marcaEditor.cfg;
    if (c.modo !== 'texto' && !c.logo) { showToast('Envie o logo ou escolha a opção Texto.', 'error'); return; }
    if (c.modo !== 'logo' && !c.texto.trim()) { showToast('Escreva o texto da marca.', 'error'); return; }
    if (marcaForca(c) < 55 && !await confirmar('Essa marca está fraca e pode ser removida com facilidade. Salvar mesmo assim?', { ok: 'Salvar assim' })) return;
    if (marcaEditor.album) { marcaEditor.album.salvar({ ...c }, document.getElementById('marcaProximos').checked); return; }
    const botao = e.target.querySelector('[type=submit]');
    botao.disabled = true;
    const { error } = await supabase.from('gal_marca').upsert({ id: 1, config: c, updated_at: new Date().toISOString() });
    botao.disabled = false;
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    showToast('Marca d’água salva!');
    closeModal(true);
    marcaEditor.aoSalvar?.(c);
}
