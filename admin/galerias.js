// ========================================
// GALERIAS DE SELECAO - gestao no painel
// Usa admin.js (modais, avisos), envio.js e marca-dagua.js
// ========================================

const galeria = { albuns: [], album: null, fotos: [], clientes: [], aba: 'fotos', filtro: 'todas' };
const areaGaleria = () => document.getElementById('galeriaArea');

// Imagens do bucket privado: precisam do login do admin
const provasCache = new Map();
const provasObserver = new IntersectionObserver((entradas) => entradas.forEach(e => {
    if (!e.isIntersecting) return;
    provasObserver.unobserve(e.target);
    carregarProva(e.target);
}), { rootMargin: '400px' });

async function carregarProva(img) {
    const caminho = img.dataset.prova;
    try {
        if (!provasCache.has(caminho)) {
            provasCache.set(caminho, supabase.storage.from('provas').download(caminho).then(({ data, error }) => {
                if (error) throw error;
                return URL.createObjectURL(data);
            }));
        }
        img.src = await provasCache.get(caminho);
    } catch {
        provasCache.delete(caminho);
        img.closest('.foto-quadro, .album-capa')?.classList.add('falhou');
    }
}
const observarProvas = (raiz) => raiz.querySelectorAll('img[data-prova]').forEach(i => provasObserver.observe(i));

const linkAlbum = (a) => `${window.location.origin}/selecao/?c=${a.codigo}`;
const linkCliente = (a, c) => `${window.location.origin}/selecao/?c=${a.codigo}#acesso=${c.token}`;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function gerarCodigo(tamanho, letras = 'abcdefghjkmnpqrstuvwxyz23456789') {
    // Descarta sobras para todas as letras terem a mesma chance
    const limite = 256 - 256 % letras.length;
    let s = '';
    while (s.length < tamanho) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < limite && s.length < tamanho) s += letras[b % letras.length];
    return s;
}

function situacaoAlbum(a) {
    if (a.status === 'rascunho') return ['Rascunho', 'badge-neutro'];
    if (a.status === 'encerrado') return ['Encerrado', 'badge-danger'];
    if (a.expira_em && new Date(a.expira_em) <= new Date()) return ['Prazo vencido', 'badge-danger'];
    return ['No ar', 'badge-success'];
}

// ----------------------------------------
// LISTA DE ALBUNS
// ----------------------------------------
async function loadGalerias() {
    galeria.album = null;
    const area = areaGaleria();
    area.innerHTML = carregandoHTML();
    try {
        const [albuns, resumo] = await Promise.all([
            supabase.from('gal_albuns').select('*').order('created_at', { ascending: false }),
            supabase.rpc('gal_resumo')
        ]);
        if (albuns.error) throw albuns.error;
        if (resumo.error) throw resumo.error;
        const r = new Map(resumo.data.map(x => [x.album_id, x]));
        galeria.albuns = albuns.data.map(a => ({ ...a, resumo: r.get(a.id) || { total: 0, enviadas: 0, clientes: 0, finalizadas: 0 } }));
        desenharAlbuns();
    } catch (e) {
        area.innerHTML = erroHTML(e, 'loadGalerias()', 'GALERIAS_SELECAO.sql');
    }
    loadGaleriasAntigas();
}

function desenharAlbuns() {
    const area = areaGaleria();
    if (!galeria.albuns.length) {
        area.innerHTML = `<div class="vazio"><i class="fas fa-images"></i><h3>Crie seu primeiro álbum de seleção</h3>
            <p>As fotos sobem com a marca d’água gravada e em baixa resolução. A original nunca sai do seu computador.</p>
            <button class="btn-action-primary" onclick="abrirFormAlbum()"><i class="fas fa-plus"></i> Novo álbum</button></div>`;
        return;
    }
    area.innerHTML = `<div class="albuns">${galeria.albuns.map(a => {
        const r = a.resumo, faltam = r.total - r.enviadas, [nome, classe] = situacaoAlbum(a);
        const enviando = envio.rodando && envio.album?.id === a.id;
        return `<button type="button" class="album" onclick="abrirAlbum('${a.id}')">
            <span class="album-capa">${r.capa ? `<img data-prova="${esc(r.capa)}" alt="">` : '<i class="fas fa-image"></i>'}<span class="badge ${classe}">${nome}</span></span>
            <span class="album-info"><strong>${esc(a.titulo)}</strong>
                <span>${plural(r.enviadas, 'foto', 'fotos')} · ${plural(r.clientes, 'pessoa', 'pessoas')}</span>
                ${r.finalizadas ? `<span class="album-aviso ok"><i class="fas fa-check"></i> ${plural(r.finalizadas, 'seleção pronta', 'seleções prontas')}</span>` : ''}
                ${enviando ? '<span class="album-aviso"><i class="fas fa-arrow-up"></i> Enviando agora</span>'
                    : faltam ? `<span class="album-aviso alerta"><i class="fas fa-triangle-exclamation"></i> Faltam ${plural(faltam, 'foto', 'fotos')}</span>` : ''}
            </span></button>`;
    }).join('')}</div>`;
    observarProvas(area);
}

// ----------------------------------------
// CRIAR / EDITAR ALBUM
// ----------------------------------------
function abrirFormAlbum(id) {
    const a = id ? galeria.album : null;
    const v = a || { titulo: '', mensagem: '', senha: gerarCodigo(6, '0123456789'), fotos_inclusas: 15, valor_extra: 25, permite_extras: true, expira_em: null };
    openModal(a ? 'Editar álbum' : 'Novo álbum de seleção', `<form class="modal-form" id="albumForm">
        <div class="form-group"><label for="albTitulo">Nome do álbum</label><input type="text" id="albTitulo" required maxlength="120" value="${esc(v.titulo)}" placeholder="Ex.: Formatura Sistemas de Informação 2026"></div>
        <div class="form-group"><label for="albMensagem">Mensagem para o cliente (opcional)</label><textarea id="albMensagem" rows="2" maxlength="500" placeholder="Ex.: Escolham com calma, o prazo é dia 10!">${esc(v.mensagem || '')}</textarea></div>
        <div class="form-row">
            <div class="form-group"><label for="albInclusas">Fotos inclusas por pessoa</label><input type="number" id="albInclusas" min="0" max="5000" required value="${v.fotos_inclusas}"></div>
            <div class="form-group"><label for="albExtra">Valor da foto extra (R$)</label><input type="number" id="albExtra" min="0" step="0.01" required value="${v.valor_extra}"></div>
        </div>
        <label class="chave"><input type="checkbox" id="albPermite" ${v.permite_extras ? 'checked' : ''}><i></i><span><b>Permitir fotos extras</b><small>Desligado, o cliente não passa do número incluso.</small></span></label>
        <div class="form-row">
            <div class="form-group"><label for="albSenha">Senha do álbum</label>
                <div class="campo-botao"><input type="text" id="albSenha" maxlength="30" value="${esc(v.senha || '')}" placeholder="Sem senha"><button type="button" class="btn-cancel" id="albGerar">Gerar</button></div></div>
            <div class="form-group"><label for="albExpira">Prazo para escolher (opcional)</label><input type="date" id="albExpira" value="${v.expira_em ? dataLocal(new Date(v.expira_em)) : ''}"></div>
        </div>
        ${a ? '' : '<p class="dica"><i class="fas fa-droplet"></i> Este álbum vai usar a sua marca d’água atual. Para mudar, use o botão <b>Marca d’água</b> antes de criar.</p>'}
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">${a ? 'Salvar' : 'Criar e escolher fotos'}</button></div>
    </form>`);
    document.getElementById('albGerar').onclick = () => { document.getElementById('albSenha').value = gerarCodigo(6, '0123456789'); modalMarcarAlterado(); };
    document.getElementById('albumForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const botao = e.target.querySelector('[type=submit]');
        botao.disabled = true;
        const expira = document.getElementById('albExpira').value;
        const dados = {
            titulo: document.getElementById('albTitulo').value.trim(),
            mensagem: document.getElementById('albMensagem').value.trim() || null,
            fotos_inclusas: Number(document.getElementById('albInclusas').value),
            valor_extra: Number(document.getElementById('albExtra').value),
            permite_extras: document.getElementById('albPermite').checked,
            senha: document.getElementById('albSenha').value.trim() || null,
            expira_em: expira ? new Date(`${expira}T23:59:59`).toISOString() : null
        };
        try {
            let destino = a?.id;
            if (a) {
                const { error } = await supabase.from('gal_albuns').update(dados).eq('id', a.id);
                if (error) throw error;
                showToast('Álbum atualizado!');
            } else {
                const marca = await marcaCarregarPadrao();
                const { data, error } = await supabase.from('gal_albuns').insert({ ...dados, marca, codigo: gerarCodigo(12) }).select('id').single();
                if (error) throw error;
                destino = data.id;
            }
            closeModal(true);
            abrirAlbum(destino);
            loadDashboardStats();
        } catch (err) {
            showToast(erroAmigavel(err), 'error');
            botao.disabled = false;
        }
    });
}

// ----------------------------------------
// TELA DO ALBUM
// ----------------------------------------
async function abrirAlbum(id) {
    if (document.querySelector('.panel-overlay.active')?.id !== 'panel-fotografia') openPanel('fotografia', { semCarregar: true });
    const area = areaGaleria();
    if (galeria.album?.id !== id) { galeria.aba = 'fotos'; galeria.filtro = 'todas'; }
    area.innerHTML = carregandoHTML();
    try {
        const [album, fotos, clientes] = await Promise.all([
            supabase.from('gal_albuns').select('*').eq('id', id).single(),
            buscarFotosAlbum(id),
            supabase.from('gal_clientes').select('*').eq('album_id', id).order('created_at', { ascending: false })
        ]);
        if (album.error) throw album.error;
        if (clientes.error) throw clientes.error;
        galeria.album = album.data;
        galeria.fotos = fotos;
        galeria.clientes = clientes.data;
        desenharAlbum();
    } catch (e) {
        area.innerHTML = erroHTML(e, `abrirAlbum('${id}')`);
    }
}

function desenharAlbum() {
    const a = galeria.album, [nome, classe] = situacaoAlbum(a);
    const publicado = a.status === 'publicado';
    const aba = (k, rotulo) => `<button type="button" role="tab" aria-selected="${galeria.aba === k}" class="${galeria.aba === k ? 'ativa' : ''}" onclick="trocarAba('${k}')">${rotulo}</button>`;
    areaGaleria().innerHTML = `
        <div class="album-cabeca">
            <button type="button" class="btn-cancel" onclick="loadGalerias()"><i class="fas fa-arrow-left"></i> Álbuns</button>
            <div class="album-titulo"><h2>${esc(a.titulo)}</h2><p><span class="badge ${classe}">${nome}</span>
                ${a.fotos_inclusas} inclusas por pessoa · ${a.permite_extras ? `extra ${formatCurrency(a.valor_extra)}` : 'sem extras'}
                ${a.senha ? ` · senha <b class="mono">${esc(a.senha)}</b>` : ' · sem senha'}${a.expira_em ? ` · até ${formatDate(a.expira_em)}` : ''}</p></div>
            <div class="album-acoes">
                ${publicado ? `<button type="button" class="btn-action-primary" onclick="convidar()"><i class="fas fa-paper-plane"></i> Enviar ao cliente</button>`
                    : `<button type="button" class="btn-action-primary" onclick="mudarStatusAlbum('publicado')"><i class="fas fa-rocket"></i> ${a.status === 'encerrado' ? 'Reabrir' : 'Publicar'}</button>`}
                <button type="button" class="btn-cancel" onclick="abrirFormAlbum('${a.id}')"><i class="fas fa-pen"></i> Editar</button>
                ${galeria.fotos.length ? '<button type="button" class="btn-cancel" onclick="trocarMarcaAlbum()"><i class="fas fa-droplet"></i> Trocar marca</button>' : ''}
                ${publicado ? `<button type="button" class="btn-cancel" onclick="mudarStatusAlbum('encerrado')"><i class="fas fa-lock"></i> Encerrar</button>` : ''}
                <button type="button" class="btn-cancel perigo" onclick="excluirAlbum()" aria-label="Excluir álbum"><i class="fas fa-trash"></i></button>
            </div>
        </div>
        <div class="abas" role="tablist">${aba('fotos', `Fotos <span id="abaFotosN">${galeria.fotos.length}</span>`)}${aba('clientes', `Seleções <span>${galeria.clientes.length}</span>`)}</div>
        <div id="albumCorpo"></div>`;
    galeria.aba === 'fotos' ? desenharAbaFotos() : desenharAbaClientes();
}

function trocarAba(k) { galeria.aba = k; desenharAlbum(); }

// Troca a marca das fotos que ja subiram. As fotos sao as mesmas no banco, entao
// link, escolhas e observacoes ficam. Nada muda ate as originais serem escolhidas.
function trocarMarcaAlbum() {
    if (envio.rodando) { showToast(`Espere terminar o envio de "${envio.album.titulo}".`, 'error'); return; }
    const a = galeria.album;
    abrirEditorMarca({ config: a.marca, album: { titulo: a.titulo, salvar: (cfg, proximos) => aplicarMarcaNova(a, cfg, proximos) } });
}

async function aplicarMarcaNova(a, cfg, proximos) {
    if (!await confirmar('Agora escolha as fotos originais deste álbum, as mesmas que você enviou. Pode selecionar todas de uma vez.', { ok: 'Escolher fotos' })) return;
    try {
        const escolhidas = await escolherFotos();
        if (!escolhidas.length) return; // o editor continua aberto
        const fotos = await buscarFotosAlbum(a.id), pares = casarFotos(fotos, escolhidas);
        if (!pares.length) { showToast('Nenhuma dessas fotos está neste álbum. Escolha os mesmos arquivos que você enviou.', 'error'); return; }
        const faltam = fotos.length - pares.length, fora = escolhidas.length - pares.length;
        if (faltam && !await confirmar(`Reconheci ${pares.length} de ${plural(fotos.length, 'foto', 'fotos')}. ${faltam === 1 ? 'A que falta fica' : `As outras ${faltam} ficam`} com a marca antiga até você completar. Começar assim?`, { ok: 'Começar' })) return;
        if (envio.rodando) { showToast(`Espere terminar o envio de "${envio.album.titulo}".`, 'error'); return; }

        const { versao: _, ...limpa } = cfg, marca = { ...limpa, versao: Date.now().toString(36) };
        const { error } = await supabase.from('gal_albuns').update({ marca }).eq('id', a.id);
        if (error) throw error;
        if (proximos) {
            const r = await supabase.from('gal_marca').upsert({ id: 1, config: limpa, updated_at: new Date().toISOString() });
            if (r.error) showToast('A marca dos próximos álbuns não foi salva: ' + erroAmigavel(r.error), 'error');
        }
        closeModal(true);
        // Esquece o envio anterior deste album: aquelas fotos precisam ir de novo
        if (envio.album?.id === a.id) { envio.album = null; envio.itens = new Map(); }
        await regravarMarca({ ...a, marca }, pares);
        if (fora) showToast(`${plural(fora, 'arquivo escolhido não é', 'arquivos escolhidos não são')} deste álbum e não ${fora === 1 ? 'foi usado' : 'foram usados'}.`);
        galeria.aba = 'fotos';
        galeria.filtro = 'todas';
        await abrirAlbum(a.id);
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function mudarStatusAlbum(status) {
    const a = galeria.album;
    const enviadas = galeria.fotos.filter(f => f.status === 'enviada').length;
    if (status === 'publicado') {
        if (!enviadas) { showToast('Envie as fotos antes de publicar.', 'error'); return; }
        const faltam = galeria.fotos.length - enviadas;
        if (faltam && !await confirmar(`Ainda ${faltam === 1 ? 'falta 1 foto' : `faltam ${faltam} fotos`}. Publicar mesmo assim?`, { ok: 'Publicar' })) return;
    } else if (!await confirmar('Encerrar o álbum corta o acesso de todos na hora. As seleções já feitas ficam salvas. Continuar?', { ok: 'Encerrar' })) return;
    const { error } = await supabase.from('gal_albuns').update({ status }).eq('id', a.id);
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    a.status = status;
    desenharAlbum();
    if (status === 'publicado') convidar();
    else showToast('Álbum encerrado. Ninguém mais acessa as fotos.');
}

function convidar() {
    const a = galeria.album, link = linkAlbum(a);
    const msg = `Olá! As fotos de "${a.titulo}" estão prontas para você escolher 📸\n\n${link}${a.senha ? `\nSenha: ${a.senha}` : ''}${a.expira_em ? `\n\nPrazo: ${formatDate(a.expira_em)}` : ''}`;
    openModal('Enviar ao cliente', `<div class="convite">
        <label for="convLink">Link do álbum</label>
        <div class="campo-botao"><input type="text" id="convLink" readonly value="${esc(link)}"><button type="button" class="btn-cancel" id="convCopiar">Copiar</button></div>
        ${a.senha ? `<p>Senha: <b class="mono">${esc(a.senha)}</b></p>` : ''}
        <label for="convMsg">Mensagem pronta</label>
        <textarea id="convMsg" rows="6">${esc(msg)}</textarea>
        <div class="form-actions"><button type="button" class="btn-cancel" id="convCopiarMsg"><i class="fas fa-copy"></i> Copiar mensagem</button>
            <button type="button" class="btn-submit" id="convWpp"><i class="fab fa-whatsapp"></i> Abrir WhatsApp</button></div></div>`);
    const texto = () => document.getElementById('convMsg').value;
    document.getElementById('convCopiar').onclick = () => copyToClipboard(link);
    document.getElementById('convCopiarMsg').onclick = () => copyToClipboard(texto(), 'Mensagem copiada!');
    document.getElementById('convWpp').onclick = () => window.open(`https://wa.me/?text=${encodeURIComponent(texto())}`, '_blank', 'noopener');
}

async function excluirAlbum() {
    const a = galeria.album;
    if (envio.rodando && envio.album.id === a.id) { showToast('Espere o envio terminar ou pause antes de excluir.', 'error'); return; }
    const n = galeria.clientes.length;
    if (!await confirmar(`Excluir "${a.titulo}" para sempre? ${plural(galeria.fotos.length, 'foto', 'fotos')} e ${plural(n, 'seleção', 'seleções')} serão apagadas. Os originais no seu computador não são afetados.`, { ok: 'Excluir álbum', perigo: true })) return;
    try {
        await apagarArquivos(a.id);
        const { error } = await supabase.from('gal_albuns').delete().eq('id', a.id);
        if (error) throw error;
        showToast('Álbum excluído.');
        loadGalerias();
        loadDashboardStats();
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function apagarArquivos(pasta) {
    for (;;) {
        const { data, error } = await supabase.storage.from('provas').list(pasta, { limit: 500 });
        if (error) throw error;
        if (!data.length) return;
        const r = await supabase.storage.from('provas').remove(data.map(f => `${pasta}/${f.name}`));
        if (r.error) throw r.error;
        if (!r.data.length) throw new Error('Não consegui apagar os arquivos do álbum.');
    }
}

// ----------------------------------------
// ABA FOTOS: envio em tempo real e retomada
// ----------------------------------------
function estadoFoto(f) {
    const i = envio.album?.id === f.album_id ? envio.itens.get(f.id) : null;
    if (i) return i;
    if (f.status === 'enviada' && !marcaEmDia(galeria.album, f)) return { estado: 'marca', progresso: 0, erro: '' };
    return { estado: f.status === 'enviada' ? 'enviada' : f.status === 'erro' ? 'erro' : 'faltando', progresso: f.status === 'enviada' ? 100 : 0, erro: f.erro || '' };
}

const FILTROS_FOTO = { todas: () => true, enviadas: e => e.estado === 'enviada', faltam: e => !['enviada', 'erro'].includes(e.estado), falhas: e => e.estado === 'erro' };

function desenharAbaFotos() {
    const corpo = document.getElementById('albumCorpo');
    corpo.innerHTML = `
        <div id="envioResumo"></div>
        <div class="dropzone" id="albumDrop" tabindex="0" role="button">
            <i class="fas fa-cloud-arrow-up"></i><p><b>Arraste as fotos ou a pasta inteira</b>, ou clique para escolher</p>
            <small>JPG, PNG ou WebP, sem limite de tamanho. Só sobe uma cópia pequena, com a marca gravada.</small></div>
        <div class="filtros" id="fotoFiltros"></div>
        <div class="foto-grade" id="fotoGrade"></div>`;
    const drop = document.getElementById('albumDrop');
    const receber = async (pegar) => {
        try {
            const lista = await pegar();
            if (!lista.length) return;
            drop.classList.add('ocupado');
            await enviarParaAlbum(galeria.album, lista);
            galeria.fotos = await buscarFotosAlbum(galeria.album.id);
            desenharAbaFotos();
        } catch (e) { showToast(erroAmigavel(e), 'error'); }
        finally { drop.classList.remove('ocupado'); }
    };
    drop.onclick = () => receber(escolherFotos);
    drop.onkeydown = (e) => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); receber(escolherFotos); } };
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('dragover'); };
    drop.ondragleave = () => drop.classList.remove('dragover');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('dragover'); receber(() => fotosArrastadas(e.dataTransfer)); };
    desenharGradeFotos();
    atualizarEnvioNaTela();
}

function desenharGradeFotos() {
    const grade = document.getElementById('fotoGrade');
    const lista = galeria.fotos.filter(f => FILTROS_FOTO[galeria.filtro](estadoFoto(f)));
    grade.innerHTML = lista.map(f => `<div class="foto-quadro" data-foto="${f.id}">
        <div class="foto-img">${f.caminho_mini ? `<img data-prova="${esc(f.caminho_mini)}" alt="">` : ''}<span class="foto-estado"></span><i class="foto-anda"></i>
            <button type="button" class="foto-x" onclick="removerFoto('${f.id}')" aria-label="Remover ${esc(f.nome_original)}"><i class="fas fa-times"></i></button></div>
        <span class="foto-nome" title="${esc(f.nome_original)}">${esc(f.nome_original)}</span></div>`).join('')
        || (galeria.fotos.length ? '<p class="empty">Nenhuma foto neste filtro.</p>' : '');
    observarProvas(grade);
}

let galeriaAgenda = 0;
document.addEventListener('envio', () => {
    if (galeriaAgenda) return;
    galeriaAgenda = setTimeout(() => { galeriaAgenda = 0; atualizarEnvioNaTela(); }, 150);
});
document.addEventListener('envio-fim', async (e) => {
    if (galeria.album?.id === e.detail.albumId && document.getElementById('fotoGrade')) {
        galeria.fotos = await buscarFotosAlbum(galeria.album.id).catch(() => galeria.fotos);
        desenharAbaFotos();
    }
    loadDashboardStats();
});

function atualizarEnvioNaTela() {
    const grade = document.getElementById('fotoGrade');
    if (!grade || !galeria.album) return;
    const cont = { enviadas: 0, faltam: 0, falhas: 0 };
    const rotulos = { fila: 'Na fila', preparando: 'Gravando marca', enviando: 'Enviando', aguardando: 'Tentando de novo', faltando: 'Falta enviar', marca: 'Marca antiga', erro: 'Falhou', enviada: '' };
    galeria.fotos.forEach(f => {
        const e = estadoFoto(f);
        cont[e.estado === 'enviada' ? 'enviadas' : e.estado === 'erro' ? 'falhas' : 'faltam']++;
        const q = grade.querySelector(`[data-foto="${f.id}"]`);
        if (!q) return;
        q.dataset.estado = e.estado;
        q.querySelector('.foto-estado').textContent = e.estado === 'enviando' ? `${e.progresso}%` : rotulos[e.estado];
        q.querySelector('.foto-estado').title = e.erro || '';
        q.querySelector('.foto-anda').style.width = e.progresso + '%';
        if (e.novos && f.caminho_mini !== e.novos.caminho_mini) {
            // Terminou agora: mostra a prova como o cliente vai ver
            Object.assign(f, e.novos, { status: 'enviada' });
            let img = q.querySelector('.foto-img img');
            if (!img) { img = document.createElement('img'); img.alt = ''; q.querySelector('.foto-img').prepend(img); }
            img.dataset.prova = f.caminho_mini;
            provasObserver.unobserve(img);
            provasObserver.observe(img);
        }
    });
    const total = galeria.fotos.length;
    document.getElementById('fotoFiltros').innerHTML = total ? [['todas', 'Todas', total], ['enviadas', 'Enviadas', cont.enviadas], ['faltam', 'Faltam', cont.faltam], ['falhas', 'Falharam', cont.falhas]]
        .filter(x => x[0] === 'todas' || x[2]).map(([k, r, n]) => `<button type="button" class="${galeria.filtro === k ? 'ativo' : ''}" onclick="filtrarFotos('${k}')">${r} <span>${n}</span></button>`).join('') : '';
    desenharResumoEnvio(cont, total);
}

function filtrarFotos(k) { galeria.filtro = k; desenharGradeFotos(); atualizarEnvioNaTela(); }

function desenharResumoEnvio(cont, total) {
    const el = document.getElementById('envioResumo');
    const aqui = envio.rodando && envio.album.id === galeria.album.id;
    const trocando = galeria.fotos.some(f => f.status === 'enviada' && !marcaEmDia(galeria.album, f));
    if (aqui) {
        const n = envioNumeros();
        el.innerHTML = `<div class="envio-painel">
            <div class="envio-pct">${n.pct}<small>%</small></div>
            <div class="envio-meio"><b>${envio.pausado ? 'Envio pausado' : navigator.onLine ? `Enviando ${n.enviadas} de ${n.total}` : 'Sem internet'}</b>
                <div class="barra grande"><i style="width:${n.pct}%"></i></div>
                <span>${n.resta ? `Faltam cerca de ${tempoCurto(n.resta)} · ` : ''}${n.velocidade ? `${(n.velocidade / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB/s · ` : ''}${n.erros ? plural(n.erros, 'falha', 'falhas') + ' · ' : ''}pode usar o painel à vontade</span></div>
            <button type="button" class="btn-cancel" onclick="envioPausar()">${envio.pausado ? 'Continuar' : 'Pausar'}</button></div>`;
    } else if (cont.faltam + cont.falhas) {
        el.innerHTML = `<div class="envio-painel parado">
            <div class="envio-pct">${Math.floor(cont.enviadas / total * 100)}<small>%</small></div>
            <div class="envio-meio"><b>${cont.enviadas} de ${total} ${trocando ? 'com a marca nova' : 'enviadas'}. ${cont.faltam + cont.falhas === 1 ? 'Falta 1' : `Faltam ${cont.faltam + cont.falhas}`}.</b>
                <div class="barra grande"><i style="width:${cont.enviadas / total * 100}%"></i></div>
                <span>${trocando ? 'As que faltam continuam no ar com a marca antiga.' : 'Continue de onde parou: o que já subiu não é enviado de novo.'}</span></div>
            <button type="button" class="btn-action-primary" onclick="continuarEnvio()"><i class="fas fa-play"></i> Continuar envio</button></div>`;
    } else el.innerHTML = '';
}

async function continuarEnvio() {
    try {
        if (envio.album?.id === galeria.album.id && envioTentarFalhas()) return;
        const { reabertos, faltam } = await retomarEnvio(galeria.album);
        if (reabertos === faltam) return;
        if (reabertos) { showToast(`${reabertos} retomadas. Para as outras ${faltam - reabertos}, escolha a pasta de novo.`); return; }
        if (!await confirmar('Escolha de novo as fotos ou a pasta deste álbum. Pode selecionar todas: eu reconheço as que já subiram e envio só as que faltam.', { ok: 'Escolher fotos' })) return;
        const escolhidas = await escolherFotos();
        if (!escolhidas.length) return;
        // So troca de marca: um arquivo de fora nao pode virar foto nova no album
        if (galeria.fotos.every(f => f.status === 'enviada')) {
            const pares = casarFotos(await buscarFotosAlbum(galeria.album.id), escolhidas).filter(p => !fotoPronta(galeria.album, p.linha));
            if (!pares.length) { showToast('Nenhuma dessas é a que está faltando. Escolha os mesmos arquivos que você enviou.', 'error'); return; }
            await regravarMarca(galeria.album, pares);
        } else await enviarParaAlbum(galeria.album, escolhidas);
        galeria.fotos = await buscarFotosAlbum(galeria.album.id);
        desenharAbaFotos();
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function removerFoto(id) {
    const f = galeria.fotos.find(x => x.id === id), e = estadoFoto(f);
    if (['fila', 'preparando', 'enviando', 'aguardando'].includes(e.estado)) { showToast('Essa foto está sendo enviada agora. Espere terminar.', 'error'); return; }
    const { count } = await supabase.from('gal_escolhas').select('*', { count: 'exact', head: true }).eq('foto_id', id).eq('estado', 'sim');
    if (!await confirmar(`Remover ${f.nome_original} do álbum?${count ? ` ${plural(count, 'pessoa escolheu', 'pessoas escolheram')} essa foto.` : ''}`, { ok: 'Remover', perigo: true })) return;
    try {
        if (f.caminho) {
            const r = await supabase.storage.from('provas').remove([f.caminho, f.caminho_mini]);
            if (r.error) throw r.error;
        }
        const { error } = await supabase.from('gal_fotos').delete().eq('id', id);
        if (error) throw error;
        envio.itens.delete(id);
        envioArquivos.esquecer(id);
        galeria.fotos = galeria.fotos.filter(x => x.id !== id);
        document.getElementById('abaFotosN').textContent = galeria.fotos.length;
        desenharGradeFotos();
        atualizarEnvioNaTela();
    } catch (err) { showToast(erroAmigavel(err), 'error'); }
}

// ----------------------------------------
// ABA SELECOES
// ----------------------------------------
function desenharAbaClientes() {
    const corpo = document.getElementById('albumCorpo'), a = galeria.album;
    if (!galeria.clientes.length) {
        corpo.innerHTML = `<div class="vazio"><i class="fas fa-user-check"></i><h3>Ninguém entrou ainda</h3><p>Quando alguém abrir o link e começar a escolher, aparece aqui.</p></div>`;
        return;
    }
    corpo.innerHTML = `<div class="table-container"><table class="data-table"><thead><tr><th>Pessoa</th><th>Situação</th><th>Fotos</th><th>Extras</th><th>Último acesso</th><th>Ações</th></tr></thead><tbody>
        ${galeria.clientes.map(c => `<tr>
            <td><b>${esc(c.nome)}</b><small>${esc(formatarTelefone(c.telefone))}</small></td>
            <td><span class="badge ${c.status === 'finalizada' ? 'badge-success' : 'badge-warning'}">${c.status === 'finalizada' ? 'Finalizada' : 'Escolhendo'}</span></td>
            <td>${c.status === 'finalizada' ? c.total_escolhidas : '-'}</td>
            <td>${c.status === 'finalizada' ? (Number(c.valor_extras) ? `<b>${formatCurrency(c.valor_extras)}</b>` : 'Nenhum') : '-'}</td>
            <td>${formatarQuando(c.ultimo_acesso)}${c.acessos > 1 ? `<small>${c.acessos} acessos</small>` : ''}</td>
            <td class="acoes">
                <button type="button" class="btn-tabela" onclick="verSelecao('${c.id}')"><i class="fas fa-images"></i> Ver fotos</button>
                <button type="button" class="tbl-btn" onclick="menuCliente('${c.id}')" aria-label="Mais opções de ${esc(c.nome)}"><i class="fas fa-ellipsis"></i></button></td>
        </tr>`).join('')}</tbody></table></div>
        <p class="dica"><i class="fas fa-circle-info"></i> Quem entrar de novo com o mesmo nome, ou com o mesmo telefone e primeiro nome, continua a própria seleção em qualquer aparelho.</p>`;
}

function menuCliente(id) {
    const a = galeria.album, c = galeria.clientes.find(x => x.id === id);
    const fone = c.telefone ? foneWhatsApp(c.telefone) : '';
    const msg = `Olá, ${c.nome.split(' ')[0]}! Este é o seu acesso pessoal às fotos de "${a.titulo}":\n${linkCliente(a, c)}`;
    openModal(c.nome, `<div class="menu-opcoes">
        <button type="button" id="mcWpp"><i class="fab fa-whatsapp"></i><span><b>Enviar link pessoal</b><small>Continua a seleção em outro aparelho.</small></span></button>
        <button type="button" id="mcCopiar"><i class="fas fa-link"></i><span><b>Copiar link pessoal</b><small>Quem tiver este link acessa a seleção dessa pessoa.</small></span></button>
        ${c.status === 'finalizada' ? `<button type="button" id="mcReabrir"><i class="fas fa-lock-open"></i><span><b>Reabrir seleção</b><small>Deixa a pessoa trocar fotos de novo.</small></span></button>
            ${Number(c.valor_extras) ? '<button type="button" id="mcCobrar"><i class="fas fa-credit-card"></i><span><b>Cobrar extras</b><small>Leva o valor pronto para Links de Pagamento.</small></span></button>' : ''}` : ''}
        <button type="button" class="perigo" id="mcExcluir"><i class="fas fa-trash"></i><span><b>Excluir pessoa</b><small>Apaga a seleção e corta o acesso.</small></span></button></div>`);
    const em = (i, fn) => { const b = document.getElementById(i); if (b) b.onclick = fn; };
    em('mcWpp', () => window.open(`https://wa.me/${fone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener'));
    em('mcCopiar', () => copyToClipboard(linkCliente(a, c)));
    em('mcReabrir', async () => {
        const { error } = await supabase.from('gal_clientes').update({ status: 'escolhendo', finalizada_em: null, total_escolhidas: null, valor_extras: null }).eq('id', id);
        if (error) return showToast(erroAmigavel(error), 'error');
        closeModal(true); showToast('Seleção reaberta.'); abrirAlbum(a.id);
    });
    em('mcCobrar', () => {
        closeModal(true);
        openPanel('pagamentos');
        document.getElementById('pgDescricao').value = `Fotos extras: ${a.titulo}`.slice(0, 200);
        document.getElementById('pgValor').value = Number(c.valor_extras).toFixed(2);
        document.getElementById('pgNome').value = c.nome;
    });
    em('mcExcluir', async () => {
        if (!await confirmar(`Excluir ${c.nome} e a seleção feita?`, { ok: 'Excluir', perigo: true })) return;
        const { error } = await supabase.from('gal_clientes').delete().eq('id', id);
        if (error) return showToast(erroAmigavel(error), 'error');
        closeModal(true); showToast('Pessoa excluída.'); abrirAlbum(a.id);
    });
}

// ----------------------------------------
// FOTOS ESCOLHIDAS: ver, exportar e separar os originais
// ----------------------------------------
const semExtensao = (n) => n.replace(/\.[^.]+$/, '');

async function verSelecao(clienteId) {
    const c = galeria.clientes.find(x => x.id === clienteId);
    let escolhas = [];
    for (let de = 0; ; de += 1000) {
        const { data, error } = await supabase.from('gal_escolhas').select('foto_id, estado, comentario').eq('cliente_id', clienteId).order('foto_id').range(de, de + 999);
        if (error) return showToast(erroAmigavel(error), 'error');
        escolhas.push(...data);
        if (data.length < 1000) break;
    }
    const porFoto = new Map(escolhas.map(e => [e.foto_id, e]));
    const de = (estado) => galeria.fotos.filter(f => porFoto.get(f.id)?.estado === estado);
    const sim = de('sim'), talvez = de('talvez');
    const quadro = (f) => `<div class="foto-quadro" data-estado="enviada"><div class="foto-img"><img data-prova="${esc(f.caminho_mini)}" alt=""></div>
        <span class="foto-nome">${esc(f.nome_original)}</span>${porFoto.get(f.id).comentario ? `<p class="foto-coment"><i class="fas fa-comment"></i> ${esc(porFoto.get(f.id).comentario)}</p>` : ''}</div>`;
    openModal(`${c.nome}: ${plural(sim.length, 'foto escolhida', 'fotos escolhidas')}`, `
        ${c.status !== 'finalizada' ? '<p class="aviso"><i class="fas fa-clock"></i> Essa pessoa ainda está escolhendo. A lista pode mudar.</p>' : ''}
        ${c.mensagem ? `<p class="aviso"><i class="fas fa-comment"></i> “${esc(c.mensagem)}”</p>` : ''}
        ${sim.length ? `<div class="selecao-acoes">
            <button type="button" class="btn-action-primary" id="selSeparar"><i class="fas fa-folder-plus"></i> Separar originais na minha pasta</button>
            <button type="button" class="btn-cancel" id="selLightroom"><i class="fas fa-copy"></i> Copiar para o Lightroom</button>
            <button type="button" class="btn-cancel" id="selTxt"><i class="fas fa-file-lines"></i> Baixar lista</button></div><div id="selAndamento"></div>` : ''}
        <div class="foto-grade">${sim.map(quadro).join('') || '<p class="empty">Nenhuma foto escolhida ainda.</p>'}</div>
        ${talvez.length ? `<h4 class="sub-title">Ficaram em dúvida (${talvez.length})</h4><div class="foto-grade">${talvez.map(quadro).join('')}</div>` : ''}`, { largura: 'xl' });
    observarProvas(document.getElementById('modalBody'));
    if (!sim.length) return;
    document.getElementById('selLightroom').onclick = () => copyToClipboard(sim.map(f => semExtensao(f.nome_original)).join(', '), 'Nomes copiados! No Lightroom: Biblioteca, Filtro, Texto, colar.');
    document.getElementById('selTxt').onclick = () => baixarTexto(
        `${galeria.album.titulo} - ${c.nome}\r\n${sim.length} fotos\r\n\r\n` + sim.map(f => f.nome_original + (porFoto.get(f.id).comentario ? `  |  ${porFoto.get(f.id).comentario}` : '')).join('\r\n'),
        `selecao-${c.nome.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cliente'}.txt`);
    document.getElementById('selSeparar').onclick = () => separarOriginais(c, sim);
}

function baixarTexto(texto, nome) {
    const url = URL.createObjectURL(new Blob(['﻿' + texto], { type: 'text/plain;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: nome });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Copia os originais escolhidos (e o RAW de mesmo nome) para uma subpasta.
// Tudo acontece no computador: nada e enviado para a internet.
async function separarOriginais(cliente, fotos) {
    if (!window.showDirectoryPicker) { showToast('Esse recurso precisa do Chrome ou do Edge no computador.', 'error'); return; }
    let raiz;
    try { raiz = await window.showDirectoryPicker({ mode: 'readwrite' }); }
    catch (e) { if (e.name !== 'AbortError') showToast(erroAmigavel(e), 'error'); return; }
    const tela = document.getElementById('selAndamento');
    const mostrar = (texto, pct) => { if (tela.isConnected) tela.innerHTML = `<div class="separar"><b>${texto}</b><div class="barra"><i style="width:${pct}%"></i></div></div>`; };
    const botao = document.getElementById('selSeparar');
    botao.disabled = true;
    try {
        mostrar('Procurando os arquivos...', 5);
        const porBase = new Map();
        const percorrer = async (dir, nivel) => {
            for await (const h of dir.values()) {
                if (h.kind === 'directory') { if (nivel < 4 && !h.name.startsWith('Selecionadas - ')) await percorrer(h, nivel + 1); }
                else {
                    const k = semExtensao(h.name).toLowerCase();
                    if (!porBase.has(k)) porBase.set(k, []);
                    porBase.get(k).push({ h, dir });
                }
            }
        };
        await percorrer(raiz, 0);

        const copiar = [], sumiram = [];
        for (const f of fotos) {
            const achados = porBase.get(semExtensao(f.nome_original).toLowerCase()) || [];
            // Nomes repetidos em pastas diferentes: o tamanho diz qual e a certa
            let exato = null;
            for (const a of achados) if (a.h.name === f.nome_original && (await a.h.getFile()).size === Number(f.tamanho)) { exato = a; break; }
            const certos = exato ? achados.filter(a => a.dir === exato.dir) : achados;
            if (certos.length) copiar.push(...certos.map(a => a.h)); else sumiram.push(f.nome_original);
        }
        if (!copiar.length) throw new Error('Não achei nenhuma dessas fotos nessa pasta. Escolha a pasta do ensaio.');

        const nomePasta = `Selecionadas - ${cliente.nome.replace(/[\\/:*?"<>|.]/g, ' ').trim()}`;
        const destino = await raiz.getDirectoryHandle(nomePasta, { create: true });
        for (let i = 0; i < copiar.length; i++) {
            mostrar(`Copiando ${i + 1} de ${copiar.length}`, 10 + 90 * i / copiar.length);
            const saida = await (await destino.getFileHandle(copiar[i].name, { create: true })).createWritable();
            await saida.write(await copiar[i].getFile());
            await saida.close();
        }
        if (tela.isConnected) tela.innerHTML = `<p class="aviso ${sumiram.length ? '' : 'ok'}"><i class="fas fa-check"></i> ${plural(copiar.length, 'arquivo copiado', 'arquivos copiados')} para a pasta “${esc(nomePasta)}”.${sumiram.length ? ` Não achei: ${sumiram.map(esc).join(', ')}.` : ''}</p>`;
    } catch (e) {
        if (tela.isConnected) tela.innerHTML = '';
        showToast(erroAmigavel(e), 'error');
    }
    botao.disabled = false;
}

// ----------------------------------------
// GALERIAS ANTIGAS (Cloudinary, sem protecao real)
// ----------------------------------------
async function loadGaleriasAntigas() {
    const el = document.getElementById('galeriasAntigas');
    const [g, s] = await Promise.all([
        supabase.from('galerias').select('*').order('criado_em', { ascending: false }),
        supabase.from('selecoes').select('*').order('criado_em', { ascending: false })
    ]);
    if (g.error || s.error || (!g.data.length && !s.data.length)) { el.innerHTML = ''; return; }
    el.innerHTML = `<details class="antigas"><summary><i class="fas fa-triangle-exclamation"></i> <span><b>Galerias do sistema antigo (${g.data.length})</b><small>Nelas dá para baixar a foto original sem marca. Não use para novos clientes.</small></span></summary>
        ${g.data.map(x => `<div class="galeria-row"><div class="galeria-row-info"><strong>${esc(x.nome_album || x.codigo)}</strong><span>${plural((x.fotos || []).length, 'foto', 'fotos')} · ${formatDate(x.criado_em)} · código ${esc(x.codigo)}</span></div>
            <div class="galeria-row-actions"><button type="button" class="tbl-btn" aria-label="Copiar link" data-link="${esc(`${location.origin}/fotografia/galeria.html?codigo=${encodeURIComponent(x.codigo)}`)}"><i class="fas fa-link"></i></button>
            <button type="button" class="tbl-btn danger" aria-label="Tirar do ar" data-galeria="${esc(x.id)}"><i class="fas fa-trash"></i></button></div></div>`).join('')}
        ${s.data.length ? `<h4 class="sub-title">Seleções recebidas no sistema antigo</h4>${s.data.map(x => `<div class="galeria-row"><div class="galeria-row-info"><strong>${esc(x.nome_cliente || 'Sem nome')}</strong><span>${esc(x.codigo)} · ${plural((x.fotos_selecionadas || []).length, 'foto', 'fotos')} · ${formatDate(x.criado_em)}</span>${x.mensagem ? `<span>“${esc(x.mensagem)}”</span>` : ''}</div>
            <div class="galeria-row-actions"><button type="button" class="tbl-btn" aria-label="Baixar lista" data-lista="${esc(x.id)}"><i class="fas fa-file-lines"></i></button><button type="button" class="tbl-btn danger" aria-label="Excluir seleção" data-selecao="${esc(x.id)}"><i class="fas fa-trash"></i></button></div></div>`).join('')}` : ''}</details>`;
    el.onclick = async (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.link) return copyToClipboard(b.dataset.link);
        if (b.dataset.lista) {
            const x = s.data.find(i => String(i.id) === b.dataset.lista);
            return baixarTexto((x.fotos_selecionadas || []).map(f => String(f).split('/').pop()).join('\r\n'), 'selecao-antiga.txt');
        }
        const tabela = b.dataset.galeria ? 'galerias' : 'selecoes';
        if (!await confirmar(b.dataset.galeria ? 'Tirar esta galeria do ar? O link para de funcionar, mas as fotos continuam na sua conta do Cloudinary: apague por lá também.' : 'Excluir esta seleção antiga?', { ok: b.dataset.galeria ? 'Tirar do ar' : 'Excluir', perigo: true })) return;
        const { error } = await supabase.from(tabela).delete().eq('id', b.dataset.galeria || b.dataset.selecao);
        if (error) return showToast(erroAmigavel(error), 'error');
        showToast('Excluída.');
        loadGaleriasAntigas();
    };
}
