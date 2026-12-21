// ========================================
// ENVIO DE FOTOS DOS ALBUNS
// * A lista de fotos e gravada no banco antes do envio: se cair a internet ou
//   fechar o navegador, da para retomar sabendo o que ja foi e o que falta.
// * A original nao sai do computador: so sobem copias pequenas com a marca.
// * Roda fora de qualquer janela: navegar no painel nao interrompe.
// ========================================

const ENVIO_SIMULTANEOS = 4;
const ENVIO_TENTATIVAS = 5;
const ENVIO_MINI = 480;
const ENVIO_TIPOS = /\.(jpe?g|png|webp)$/i;

const envio = {
    album: null,
    itens: new Map(),   // id da foto -> { id, nome, tamanho, file, estado, progresso, erro }
    rodando: false,
    pausado: false,
    ativos: 0,
    fila: [],
    bytes: 0,
    inicio: 0,
    logo: null,
    trava: null
};

const chaveArquivo = (f) => `${f.name}|${f.size}|${f.lastModified}`;
const espera = (ms) => new Promise(r => setTimeout(r, ms));
const avisarEnvio = () => document.dispatchEvent(new CustomEvent('envio'));

// ----------------------------------------
// Memoria dos arquivos (Chrome e Edge): permite retomar sem escolher de novo
// ----------------------------------------
const envioArquivos = {
    abrir: () => new Promise((ok, erro) => {
        const r = indexedDB.open('jvc-envio', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('arquivos');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => erro(r.error);
    }),
    async usar(modo, fn) {
        try {
            const db = await this.abrir();
            return await new Promise((ok, erro) => {
                const t = db.transaction('arquivos', modo);
                const r = fn(t.objectStore('arquivos'));
                t.oncomplete = () => { db.close(); ok(r?.result); };
                t.onerror = () => { db.close(); erro(t.error); };
            });
        } catch { return undefined; } // sem suporte: so perde a retomada automatica
    },
    guardar(id, handle) { return this.usar('readwrite', s => s.put(handle, id)); },
    ler(id) { return this.usar('readonly', s => s.get(id)); },
    esquecer(id) { return this.usar('readwrite', s => s.delete(id)); }
};

// Janela de escolha de fotos. Devolve [{ file, handle }]
async function escolherFotos() {
    if (window.showOpenFilePicker) {
        try {
            const handles = await window.showOpenFilePicker({
                multiple: true,
                types: [{ description: 'Fotos', accept: { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'] } }]
            });
            return Promise.all(handles.map(async handle => ({ handle, file: await handle.getFile() })));
        } catch (e) {
            if (e.name === 'AbortError') return [];
        }
    }
    return new Promise((ok) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.accept = 'image/jpeg,image/png,image/webp';
        input.onchange = () => ok(Array.from(input.files).map(file => ({ file })));
        input.oncancel = () => ok([]);
        input.click();
    });
}

// Arrastar e soltar, inclusive pastas inteiras
async function fotosArrastadas(dataTransfer) {
    const itens = Array.from(dataTransfer.items || []).filter(i => i.kind === 'file');
    if (!itens.length || !itens[0].getAsFileSystemHandle) return Array.from(dataTransfer.files).map(file => ({ file }));
    const handles = await Promise.all(itens.map(i => i.getAsFileSystemHandle()));
    const saida = [];
    const percorrer = async (h) => {
        if (!h) return;
        if (h.kind === 'file') saida.push({ handle: h, file: await h.getFile() });
        else for await (const filho of h.values()) await percorrer(filho);
    };
    for (const h of handles) await percorrer(h);
    return saida;
}

// ----------------------------------------
// Preparar lista
// ----------------------------------------
async function buscarFotosAlbum(albumId) {
    const todas = [];
    for (let de = 0; ; de += 1000) {
        const { data, error } = await supabase.from('gal_fotos').select('*').eq('album_id', albumId).order('ordem').order('id').range(de, de + 999);
        if (error) throw error;
        todas.push(...data);
        if (data.length < 1000) return todas;
    }
}

// Trocar a marca de um album gera uma versao nova, que entra no nome do arquivo.
// A foto continua no ar com a marca antiga ate a nova terminar de subir.
const sufixoMarca = (album) => album.marca?.versao ? '-' + album.marca.versao : '';
const marcaEmDia = (album, foto) => !album.marca?.versao || !!foto.caminho?.includes(sufixoMarca(album) + '-g.');
const fotoPronta = (album, foto) => foto.status === 'enviada' && marcaEmDia(album, foto);

// Liga os arquivos escolhidos as fotos que ja estao no album. Copiar a pasta pode
// mudar a data do arquivo: ai vale nome e tamanho, se nao houver duas iguais.
function casarFotos(existentes, escolhidas) {
    const exata = new Map(existentes.map(f => [f.chave, f])), parecida = new Map();
    const quase = (nome, tamanho) => `${nome}|${tamanho}`;
    existentes.forEach(f => { const k = quase(f.nome_original, f.tamanho); parecida.set(k, parecida.has(k) ? null : f); });
    const pares = new Map();
    escolhidas.forEach(e => { const f = exata.get(chaveArquivo(e.file)); if (f) pares.set(f.id, { linha: f, ...e }); });
    escolhidas.forEach(e => {
        const f = exata.has(chaveArquivo(e.file)) ? null : parecida.get(quase(e.file.name, e.file.size));
        if (f && !pares.has(f.id)) pares.set(f.id, { linha: f, ...e });
    });
    return [...pares.values()];
}

// Grava a marca nova nas fotos que ja estao no album, sem acrescentar nenhuma
async function regravarMarca(album, pares) {
    const prontos = pares.filter(p => !fotoPronta(album, p.linha));
    prontos.forEach(p => { if (p.handle) envioArquivos.guardar(p.linha.id, p.handle); });
    await envioIniciar(album, prontos);
}

// Compara o que foi escolhido com o que ja existe e comeca a enviar
async function enviarParaAlbum(album, escolhidas) {
    if (envio.rodando && envio.album.id !== album.id) {
        showToast(`Espere terminar o envio de "${envio.album.titulo}".`, 'error');
        return;
    }
    const validas = escolhidas.filter(e => ENVIO_TIPOS.test(e.file.name) && e.file.size > 0);
    const ignoradas = escolhidas.length - validas.length;
    if (!validas.length) {
        if (escolhidas.length) showToast('Nenhuma foto compatível. Use JPG, PNG ou WebP (exporte RAW e HEIC antes).', 'error');
        return;
    }

    const existentes = await buscarFotosAlbum(album.id);
    const porChave = new Map(existentes.map(f => [f.chave, f]));
    const vistos = new Set();
    const novas = [];
    let jaEnviadas = 0;
    const prontos = [];
    for (const e of validas) {
        const chave = chaveArquivo(e.file);
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        const linha = porChave.get(chave);
        if (linha && fotoPronta(album, linha)) jaEnviadas++;
        else if (linha) prontos.push({ linha, ...e });
        else novas.push({ chave, ...e });
    }

    novas.sort((a, b) => a.file.name.localeCompare(b.file.name, 'pt-BR', { numeric: true }));
    let ordem = existentes.reduce((m, f) => Math.max(m, f.ordem), 0);
    for (let i = 0; i < novas.length; i += 200) {
        const lote = novas.slice(i, i + 200);
        const { data, error } = await supabase.from('gal_fotos').insert(lote.map(n => ({
            album_id: album.id, ordem: ++ordem, nome_original: n.file.name, chave: n.chave, tamanho: n.file.size
        }))).select();
        if (error) throw error;
        const porC = new Map(data.map(d => [d.chave, d]));
        lote.forEach(n => prontos.push({ linha: porC.get(n.chave), file: n.file, handle: n.handle }));
    }

    if (jaEnviadas) showToast(`${jaEnviadas} foto${jaEnviadas > 1 ? 's' : ''} já estava${jaEnviadas > 1 ? 'm' : ''} no álbum e não ${jaEnviadas > 1 ? 'serão enviadas' : 'será enviada'} de novo.`);
    if (ignoradas) showToast(`${ignoradas} arquivo${ignoradas > 1 ? 's' : ''} ignorado${ignoradas > 1 ? 's' : ''}: formato não aceito.`, 'error');
    prontos.forEach(p => { if (p.handle) envioArquivos.guardar(p.linha.id, p.handle); });
    await envioIniciar(album, prontos);
}

// Retoma sem escolher os arquivos de novo. Devolve quantos conseguiu reabrir.
async function retomarEnvio(album) {
    const faltam = (await buscarFotosAlbum(album.id)).filter(f => !fotoPronta(album, f));
    const prontos = [];
    for (const linha of faltam) {
        const handle = await envioArquivos.ler(linha.id);
        if (!handle) continue;
        try {
            if (await handle.queryPermission({ mode: 'read' }) !== 'granted'
                && await handle.requestPermission({ mode: 'read' }) !== 'granted') break;
            const file = await handle.getFile();
            if (file.name === linha.nome_original && file.size === linha.tamanho) prontos.push({ linha, file, handle });
        } catch { /* arquivo movido ou apagado: pede para escolher */ }
    }
    if (prontos.length) await envioIniciar(album, prontos);
    return { reabertos: prontos.length, faltam: faltam.length };
}

// ----------------------------------------
// Execucao
// ----------------------------------------
async function envioIniciar(album, prontos) {
    if (!envio.rodando) {
        envio.album = album;
        envio.itens = new Map();
        envio.fila = [];
        envio.bytes = 0;
        envio.inicio = Date.now();
        envio.pausado = false;
        envio.logo = await marcaCarregarLogo(normalizarMarca(album.marca));
        await document.fonts?.load('900 40px Archivo').catch(() => {});
    }
    for (const p of prontos) {
        const atual = envio.itens.get(p.linha.id);
        if (atual && atual.estado !== 'erro') continue;
        envio.itens.set(p.linha.id, { id: p.linha.id, nome: p.linha.nome_original, tamanho: p.linha.tamanho, file: p.file, estado: 'fila', progresso: 0, erro: '',
            antigos: p.linha.status === 'enviada' ? [p.linha.caminho, p.linha.caminho_mini] : null });
        envio.fila.push(p.linha.id);
    }
    if (!envio.fila.length) return;
    envio.rodando = true;
    envioManterAcordado();
    envioBombear();
    avisarEnvio();
}

function envioBombear() {
    while (!envio.pausado && envio.ativos < ENVIO_SIMULTANEOS && envio.fila.length) {
        const item = envio.itens.get(envio.fila.shift());
        envio.ativos++;
        envioProcessar(item).finally(() => {
            envio.ativos--;
            if (!envio.ativos && !envio.fila.length) envioTerminou();
            else envioBombear();
            avisarEnvio();
        });
    }
}

// Uma foto por vez na memoria: arquivos de 40 MP travariam o navegador
let envioVez = Promise.resolve();
function envioNaVez(fn) {
    const r = envioVez.then(fn);
    envioVez = r.catch(() => {});
    return r;
}

const paraBlob = (canvas, q) => new Promise((ok, erro) =>
    canvas.toBlob(b => {
        if (b?.type === 'image/webp') return ok(b);
        canvas.toBlob(j => j ? ok(j) : erro(new Error('Falha ao gerar a prova')), 'image/jpeg', q);
    }, 'image/webp', q));

async function envioPreparar(item) {
    let bmp;
    try {
        bmp = await createImageBitmap(item.file, { imageOrientation: 'from-image' });
    } catch {
        const e = new Error('Arquivo corrompido ou ilegível');
        e.definitivo = true;
        throw e;
    }
    try {
        const cfg = normalizarMarca(envio.album.marca);
        const grande = marcaAplicar(bmp, bmp.width, bmp.height, cfg.resolucao, cfg, envio.logo, item.id);
        const mini = marcaAplicar(bmp, bmp.width, bmp.height, ENVIO_MINI, cfg, envio.logo, item.id);
        return {
            largura: grande.width, altura: grande.height,
            grande: await paraBlob(grande, cfg.qualidade / 100),
            mini: await paraBlob(mini, 0.6)
        };
    } finally { bmp.close(); }
}

async function envioSubir(caminho, blob, aoAndar) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw Object.assign(new Error('Sessão expirada. Entre no painel de novo.'), { definitivo: true });
    return new Promise((ok, erro) => {
        const x = new XMLHttpRequest();
        x.open('POST', `${SUPABASE_URL}/storage/v1/object/provas/${caminho}`);
        x.setRequestHeader('apikey', SUPABASE_ANON_KEY);
        x.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
        x.setRequestHeader('Content-Type', blob.type);
        x.setRequestHeader('x-upsert', 'true');
        x.setRequestHeader('cache-control', 'max-age=3600');
        x.timeout = 120000;
        x.upload.onprogress = (e) => aoAndar(e.loaded);
        x.onload = () => {
            if (x.status < 300) return ok();
            let msg = '';
            try { msg = JSON.parse(x.responseText).message; } catch { /* sem corpo */ }
            erro(Object.assign(new Error(msg || `Erro ${x.status} no servidor`), { definitivo: [400, 403, 413, 415].includes(x.status) }));
        };
        x.onerror = () => erro(new Error('Sem conexão'));
        x.ontimeout = () => erro(new Error('A conexão demorou demais'));
        x.send(blob);
    });
}

async function envioProcessar(item) {
    let copias;
    for (let tentativa = 1; ; tentativa++) {
        try {
            if (!copias) {
                item.estado = 'preparando';
                avisarEnvio();
                copias = await envioNaVez(() => envioPreparar(item));
            }
            item.estado = 'enviando';
            const total = copias.grande.size + copias.mini.size;
            const ext = copias.grande.type === 'image/webp' ? 'webp' : 'jpg';
            const base = `${envio.album.id}/${item.id}${sufixoMarca(envio.album)}`;
            const andou = (n) => { item.progresso = Math.min(99, Math.round(n / total * 100)); avisarEnvio(); };
            await envioSubir(`${base}-p.${ext}`, copias.mini, andou);
            await envioSubir(`${base}-g.${ext}`, copias.grande, n => andou(copias.mini.size + n));
            const novos = { caminho: `${base}-g.${ext}`, caminho_mini: `${base}-p.${ext}` };
            const { error } = await supabase.from('gal_fotos').update({
                status: 'enviada', erro: null, largura: copias.largura, altura: copias.altura, ...novos
            }).eq('id', item.id);
            if (error) throw error;
            item.novos = novos;
            // So apaga a versao antiga depois que a nova ja esta valendo
            const sobras = (item.antigos || []).filter(c => c && !Object.values(novos).includes(c));
            if (sobras.length) await supabase.storage.from('provas').remove(sobras).catch(() => {});
            item.estado = 'enviada';
            item.progresso = 100;
            item.file = null;
            envio.bytes += total;
            envioArquivos.esquecer(item.id);
            return;
        } catch (e) {
            if (e.definitivo || tentativa >= ENVIO_TENTATIVAS) {
                item.estado = 'erro';
                item.erro = e.message || 'Falha no envio';
                // Na troca de marca a foto antiga continua valendo para o cliente
                if (!item.antigos) supabase.from('gal_fotos').update({ status: 'erro', erro: item.erro.slice(0, 200) }).eq('id', item.id).then(() => {});
                return;
            }
            item.estado = 'aguardando';
            item.progresso = 0;
            item.erro = `Tentando de novo (${tentativa + 1} de ${ENVIO_TENTATIVAS})`;
            avisarEnvio();
            if (!navigator.onLine) {
                // Sem internet nao gasta tentativa: espera voltar
                await new Promise(r => window.addEventListener('online', r, { once: true }));
                tentativa--;
            }
            await espera(Math.min(15000, 1000 * 2 ** (tentativa - 1)));
            item.erro = '';
        }
    }
}

function envioTerminou() {
    envio.rodando = false;
    envio.trava?.release?.().catch(() => {});
    envio.trava = null;
    const n = envioNumeros();
    if (n.erros) showToast(`${n.enviadas} enviadas e ${n.erros} com falha. Veja quais no álbum.`, 'error');
    else showToast(`Pronto! ${n.enviadas} foto${n.enviadas === 1 ? '' : 's'} no álbum "${envio.album.titulo}".`);
    document.dispatchEvent(new CustomEvent('envio-fim', { detail: { albumId: envio.album.id } }));
}

async function envioManterAcordado() {
    try { envio.trava = await navigator.wakeLock?.request('screen'); } catch { /* opcional */ }
}

function envioPausar() {
    envio.pausado = !envio.pausado;
    if (!envio.pausado) envioBombear();
    avisarEnvio();
}

function envioTentarFalhas() {
    const falhas = [...envio.itens.values()].filter(i => i.estado === 'erro' && i.file);
    if (!falhas.length) return false;
    falhas.forEach(i => { i.estado = 'fila'; i.erro = ''; i.progresso = 0; envio.fila.push(i.id); });
    envio.rodando = true;
    envio.pausado = false;
    envioManterAcordado();
    envioBombear();
    avisarEnvio();
    return true;
}

function envioNumeros() {
    const itens = [...envio.itens.values()];
    const total = itens.length;
    const enviadas = itens.filter(i => i.estado === 'enviada').length;
    const erros = itens.filter(i => i.estado === 'erro').length;
    const pct = total ? Math.floor(itens.reduce((s, i) => s + (i.estado === 'erro' ? 100 : i.progresso), 0) / total) : 0;
    const seg = (Date.now() - envio.inicio) / 1000;
    const faltam = total - enviadas - erros;
    const resta = enviadas >= 3 && faltam && !envio.pausado ? Math.ceil(seg / enviadas * faltam) : 0;
    return { total, enviadas, erros, faltam, pct, resta, velocidade: seg > 2 ? envio.bytes / seg : 0 };
}

const tempoCurto = (s) => s < 60 ? `${s} s` : s < 3600 ? `${Math.ceil(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.ceil(s % 3600 / 60)} min`;

// ----------------------------------------
// Barra flutuante: acompanha o envio em qualquer tela
// ----------------------------------------
let envioDesenho = 0;
document.addEventListener('envio', () => {
    if (envioDesenho) return;
    envioDesenho = setTimeout(() => { envioDesenho = 0; envioDesenharBarra(); }, 120);
});

function envioDesenharBarra() {
    const barra = document.getElementById('envioBarra');
    if (!envio.album || !envio.itens.size || barra.dataset.fechada === envio.album.id && !envio.rodando) { barra.hidden = true; return; }
    if (envio.rodando) delete barra.dataset.fechada;
    const n = envioNumeros();
    const situacao = !envio.rodando ? (n.erros ? `${n.erros} com falha` : 'Tudo enviado')
        : envio.pausado ? 'Pausado'
        : !navigator.onLine ? 'Sem internet: continua quando voltar'
        : n.resta ? `Faltam ${tempoCurto(n.resta)}` : 'Enviando';
    barra.hidden = false;
    barra.innerHTML = `
        <div class="envio-topo"><b>${esc(envio.album.titulo)}</b><span>${n.enviadas} de ${n.total}</span></div>
        <div class="barra"><i style="width:${n.pct}%" class="${!envio.rodando && n.erros ? 'fraca' : ''}"></i></div>
        <div class="envio-pe"><span>${situacao}</span><div>
            ${envio.rodando ? `<button type="button" onclick="envioPausar()">${envio.pausado ? 'Continuar' : 'Pausar'}</button>` : ''}
            <button type="button" onclick="abrirAlbum('${envio.album.id}')">Ver álbum</button>
            ${envio.rodando ? '' : '<button type="button" aria-label="Fechar" onclick="envioFecharBarra()"><i class="fas fa-times"></i></button>'}
        </div></div>`;
}

function envioFecharBarra() {
    const barra = document.getElementById('envioBarra');
    barra.dataset.fechada = envio.album.id;
    barra.hidden = true;
}

window.addEventListener('beforeunload', (e) => {
    if (envio.rodando) { e.preventDefault(); e.returnValue = ''; }
});
['online', 'offline'].forEach(ev => window.addEventListener(ev, avisarEnvio));
