// ========================================
// SELECAO DE FOTOS - pagina do cliente
// A seguranca real esta no servidor: aqui so chegam copias pequenas, com a
// marca ja gravada nos pixels, e somente para quem tem acesso ao album.
// Os bloqueios desta pagina (print, clique direito) sao uma barreira extra.
// ========================================
(() => {
    const API = 'https://gzetvnqnqmjrkcfsjxyk.supabase.co';
    const CHAVE = 'sb_publishable_i5bIlH9xOl7Oeh3MEVnuXg_F7Zp3aZ5';
    const $ = (id) => document.getElementById(id);
    const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

    const codigo = (new URLSearchParams(location.search).get('c') || '').trim().toLowerCase();
    const guarda = {
        ler: (k) => { try { return localStorage.getItem(`jvc-sel-${codigo}-${k}`); } catch { return null; } },
        gravar: (k, v) => { try { localStorage.setItem(`jvc-sel-${codigo}-${k}`, v); } catch { /* aba anonima */ } },
        apagar: (k) => { try { localStorage.removeItem(`jvc-sel-${codigo}-${k}`); } catch { /* nada */ } }
    };

    // O link pessoal traz o acesso depois do #, que nunca vai para servidores
    const doLink = location.hash.match(/^#acesso=([0-9a-f]{64})$/);
    if (doLink) {
        if (guarda.ler('acesso') !== doLink[1]) guarda.apagar('pendentes');
        guarda.gravar('acesso', doLink[1]);
        history.replaceState(null, '', location.pathname + location.search);
    }
    let acesso = doLink?.[1] || guarda.ler('acesso');
    let dados = null, fotos = [], porId = new Map(), filtro = 'todas', visiveis = [], atual = -1;

    async function rpc(nome, corpo) {
        const r = await fetch(`${API}/rest/v1/rpc/${nome}`, {
            method: 'POST',
            headers: { apikey: CHAVE, 'Content-Type': 'application/json' },
            body: JSON.stringify(corpo)
        });
        if (!r.ok) throw new Error('servidor');
        return r.json();
    }

    // ----------------------------------------
    // Avisos
    // ----------------------------------------
    let avisoTempo = 0;
    function avisar(texto) {
        const a = $('aviso');
        a.textContent = texto;
        a.hidden = false;
        // popover fica acima das janelas abertas
        if (a.showPopover) { a.popover = 'manual'; try { a.hidePopover(); } catch { /* ja fechado */ } a.showPopover(); }
        clearTimeout(avisoTempo);
        avisoTempo = setTimeout(() => { try { a.hidePopover?.(); } catch { /* ja fechado */ } a.hidden = true; }, 3800);
    }

    // ----------------------------------------
    // Entrada
    // ----------------------------------------
    const ERROS = {
        bloqueado: 'Muitas tentativas. Espere 15 minutos e tente de novo.',
        nao_encontrado: 'Não encontrei este álbum. Confira o link com o João.',
        senha: 'Senha incorreta. Confira a mensagem que você recebeu.',
        nome: 'Escreva o seu nome.',
        telefone: 'Confira o número, com DDD.',
        lotado: 'Este álbum atingiu o limite de acessos. Fale com o João.',
        acesso: 'Este álbum não está mais disponível.'
    };

    function telaEntrada(titulo, mensagem, { form = false, ajuda = false } = {}) {
        $('entrada').hidden = false;
        $('galeria').hidden = true;
        $('entTitulo').textContent = titulo;
        $('entMensagem').textContent = mensagem || '';
        $('entForm').hidden = !form;
        $('entAjuda').hidden = !ajuda;
    }

    async function iniciar() {
        if (!codigo) return telaEntrada('Link incompleto', 'Abra de novo o link que você recebeu do João.', { ajuda: true });
        try {
            if (acesso) {
                const d = await rpc('gal_dados', { p_token: acesso });
                if (!d.erro) return abrirGaleria(d);
                guarda.apagar('acesso');
                acesso = null;
            }
            const a = await rpc('gal_abrir', { p_codigo: codigo });
            if (a.erro === 'encerrado') return telaEntrada(a.titulo, 'O prazo para escolher as fotos deste álbum terminou.', { ajuda: true });
            if (a.erro) return telaEntrada('Álbum indisponível', ERROS[a.erro], { ajuda: true });
            telaEntrada(a.titulo, a.mensagem || 'Entre para ver e escolher as suas fotos.', { form: true });
            $('entSenhaCampo').hidden = !a.pede_senha;
            $('entSenha').required = a.pede_senha;
        } catch {
            telaEntrada('Sem conexão', 'Confira a sua internet. Vou tentar de novo sozinho.');
            setTimeout(iniciar, 5000);
        }
    }

    $('entForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const botao = e.target.querySelector('button');
        $('entErro').textContent = '';
        botao.disabled = true;
        botao.textContent = 'Entrando...';
        try {
            const r = await rpc('gal_entrar', { p_codigo: codigo, p_senha: $('entSenha').value, p_nome: $('entNome').value, p_telefone: $('entFone').value });
            if (r.erro) { $('entErro').textContent = ERROS[r.erro] || 'Não consegui entrar. Tente de novo.'; return; }
            acesso = r.token;
            guarda.apagar('pendentes');
            guarda.gravar('acesso', acesso);
            const d = await rpc('gal_dados', { p_token: acesso });
            if (d.erro) { $('entErro').textContent = ERROS.acesso; return; }
            abrirGaleria(d);
        } catch { $('entErro').textContent = 'Sem conexão. Confira a internet e tente de novo.'; }
        finally { botao.disabled = false; botao.textContent = 'Ver minhas fotos'; }
    });

    // ----------------------------------------
    // Imagens: baixadas com o acesso do cliente e desenhadas em canvas
    // ----------------------------------------
    const cacheImg = new Map(), filaImg = [];
    let baixando = 0;

    function baixar(caminho, urgente = false) {
        if (cacheImg.has(caminho)) {
            const i = urgente ? filaImg.findIndex(f => f.caminho === caminho) : -1;
            if (i > 0) filaImg.unshift(filaImg.splice(i, 1)[0]);
            return cacheImg.get(caminho);
        }
        const p = new Promise((ok, erro) => filaImg[urgente ? 'unshift' : 'push']({ caminho, ok, erro }));
        cacheImg.set(caminho, p);
        p.catch(() => cacheImg.delete(caminho));
        puxarImagens();
        return p;
    }

    // O João pode trocar as provas com a página aberta: busca os endereços novos
    let renovando = null;
    async function enderecoNovo(caminho) {
        renovando ||= rpc('gal_dados', { p_token: acesso }).then(d => (d.fotos || []).forEach(n => {
            const f = porId.get(n.id);
            if (f) { f.g = n.g; f.p = n.p; f.l = n.l; f.a = n.a; }
        })).finally(() => setTimeout(() => { renovando = null; }, 3000));
        await renovando;
        return porId.get(caminho.split('/')[1].slice(0, 36))?.[caminho.includes('-g.') ? 'g' : 'p'] || caminho;
    }

    function puxarImagens() {
        while (baixando < 6 && filaImg.length) {
            const { caminho, ok, erro } = filaImg.shift();
            let atual = caminho;
            baixando++;
            (async () => {
                for (let n = 0; ; n++) {
                    try {
                        const r = await fetch(`${API}/storage/v1/object/authenticated/provas/${atual}`, { headers: { apikey: CHAVE, 'x-galeria-token': acesso } });
                        if (!r.ok) { if (r.status < 500) atual = await enderecoNovo(caminho); throw new Error(r.status); }
                        return await r.blob();
                    } catch (e) { if (n >= 3) throw e; if (atual === caminho) await new Promise(x => setTimeout(x, 700 * 2 ** n)); }
                }
            })().then(ok, erro).finally(() => { baixando--; puxarImagens(); });
        }
    }

    async function pintar(canvas, caminho, { urgente = false, assinar = false } = {}) {
        canvas.dataset.quer = caminho;
        const bmp = await createImageBitmap(await baixar(caminho, urgente));
        if (canvas.dataset.quer !== caminho) { bmp.close(); return false; }
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        if (assinar) assinarProva(ctx, canvas.width, canvas.height);
        return true;
    }

    // Nome de quem esta vendo, bem leve: um print vazado mostra de quem veio
    function assinarProva(ctx, w, h) {
        const texto = `${dados.cliente.nome} · ${new Date().toLocaleDateString('pt-BR')}`;
        const px = Math.max(12, w * 0.018);
        ctx.save();
        ctx.font = `700 ${px}px Archivo, Arial, sans-serif`;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = px * 0.12;
        ctx.strokeStyle = '#000';
        ctx.fillStyle = '#fff';
        const largo = ctx.measureText(texto).width + px * 5;
        for (let y = h * 0.12, l = 0; y < h; y += h * 0.2, l++) for (let x = -(l % 2) * largo / 2; x < w; x += largo) { ctx.strokeText(texto, x, y); ctx.fillText(texto, x, y); }
        ctx.restore();
    }

    // Carrega ao chegar perto e solta a memoria ao se afastar
    const perto = new IntersectionObserver((entradas) => entradas.forEach(({ target, isIntersecting }) => {
        const canvas = target.querySelector('canvas'), f = porId.get(target.dataset.id);
        if (isIntersecting) {
            if (canvas.classList.contains('pronta')) return;
            target.classList.remove('falhou');
            pintar(canvas, f.p).then(ok => ok && canvas.classList.add('pronta')).catch(() => target.classList.add('falhou'));
        } else {
            canvas.dataset.quer = '';
            canvas.classList.remove('pronta');
            canvas.width = canvas.height = 1;
        }
    }), { rootMargin: '1200px 0px' });

    // ----------------------------------------
    // Galeria
    // ----------------------------------------
    const travada = () => dados.cliente.status === 'finalizada';
    const com = (estado) => fotos.filter(f => f.e === estado);

    function abrirGaleria(d) {
        dados = d;
        fotos = d.fotos;
        porId = new Map(fotos.map(f => [f.id, f]));
        // Escolhas que ficaram no aparelho sem chegar ao servidor
        if (!travada()) for (const [id, p] of pendentes) { const f = porId.get(id); if (f) { f.e = p.e; f.c = p.c; } else pendentes.delete(id); }
        else { pendentes.clear(); guarda.apagar('pendentes'); }
        $('entrada').hidden = true;
        $('galeria').hidden = false;
        document.title = `${d.album.titulo} · Escolha suas fotos`;
        $('galTitulo').textContent = d.album.titulo;
        document.body.classList.toggle('travada', travada());
        $('btnFinalizar').hidden = travada();
        $('faixa').hidden = !travada();
        if (travada()) $('faixa').textContent = `Seleção enviada em ${new Date(d.cliente.finalizada_em).toLocaleDateString('pt-BR')}. Para mudar alguma foto, fale com o João.`;
        filtro = travada() ? 'sim' : filtro;
        desenhar();
        enviarPendentes();
    }

    const FILTROS = [['todas', 'Todas', () => true], ['sim', 'Quero', f => f.e === 'sim'], ['talvez', 'Talvez', f => f.e === 'talvez'], ['ver', 'Faltam ver', f => !f.e], ['nao', 'Descartadas', f => f.e === 'nao']];

    function desenhar() {
        const teste = FILTROS.find(f => f[0] === filtro)[2];
        visiveis = fotos.filter(teste);
        const grade = $('grade');
        perto.disconnect();
        grade.replaceChildren(...visiveis.map(f => {
            const el = document.createElement('div');
            el.className = 'foto';
            el.dataset.id = f.id;
            el.style.setProperty('--r', (f.l && f.a ? f.l / f.a : 1.5).toFixed(3));
            el.append(document.createElement('canvas'));
            const abrir = Object.assign(document.createElement('button'), { type: 'button', className: 'foto-abrir' });
            abrir.setAttribute('aria-label', `Ampliar foto ${f.n}`);
            const cor = Object.assign(document.createElement('button'), { type: 'button', className: 'coracao' });
            el.append(abrir, Object.assign(document.createElement('span'), { className: 'foto-num', textContent: f.n }), cor);
            aparencia(el, f);
            perto.observe(el);
            return el;
        }));
        const vazio = $('vazio');
        vazio.hidden = visiveis.length > 0;
        vazio.textContent = !fotos.length ? 'As fotos ainda estão chegando. Volte daqui a pouco.' : { sim: 'Toque no coração das fotos que você quer.', talvez: 'Nenhuma foto em dúvida.', ver: 'Você já viu todas as fotos!', nao: 'Nenhuma foto descartada.' }[filtro] || '';
        numeros();
    }

    function aparencia(el, f) {
        f.e ? el.dataset.estado = f.e : delete el.dataset.estado;
        const cor = el.querySelector('.coracao');
        cor.textContent = f.e === 'sim' ? '♥' : '♡';
        cor.setAttribute('aria-pressed', f.e === 'sim');
        cor.setAttribute('aria-label', f.e === 'sim' ? `Tirar foto ${f.n} da seleção` : `Quero a foto ${f.n}`);
        const nota = el.querySelector('.foto-nota');
        if (f.c && !nota) el.append(Object.assign(document.createElement('span'), { className: 'foto-nota', textContent: '✎' }));
        else if (!f.c) nota?.remove();
    }

    function numeros() {
        const { inclusas, valor_extra, permite_extras } = dados.album;
        const n = com('sim').length, extras = Math.max(0, n - inclusas);
        $('medTexto').textContent = extras ? `${inclusas} inclusas + ${plural(extras, 'extra', 'extras')}` : `${n} de ${inclusas} escolhidas`;
        $('medExtra').textContent = extras && Number(valor_extra) ? `+ ${reais(extras * valor_extra)}`
            : n >= inclusas && !extras ? (permite_extras && Number(valor_extra) ? `Extra: ${reais(valor_extra)} cada` : 'Completo!') : `Faltam ${inclusas - n}`;
        if (extras && !Number(valor_extra)) $('medExtra').textContent = '';
        $('medBarra').style.width = `${inclusas ? Math.min(100, n / inclusas * 100) : 100}%`;
        $('btnFinalizar').disabled = !n;
        $('dueloConvite').hidden = travada() || com('talvez').length < 2;
        $('filtros').replaceChildren(...FILTROS.map(([k, nome, t]) => {
            const b = Object.assign(document.createElement('button'), { type: 'button' });
            b.dataset.filtro = k;
            b.setAttribute('aria-pressed', k === filtro);
            b.append(`${nome} `, Object.assign(document.createElement('span'), { textContent: fotos.filter(t).length }));
            return b;
        }));
    }

    $('filtros').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        filtro = b.dataset.filtro;
        desenhar();
        window.scrollTo(0, 0);
    });

    $('grade').addEventListener('click', (e) => {
        const el = e.target.closest('.foto');
        if (!el) return;
        const f = porId.get(el.dataset.id);
        if (e.target.closest('.coracao')) return marcar(f, f.e === 'sim' ? null : 'sim');
        if (el.classList.contains('falhou')) { perto.unobserve(el); perto.observe(el); return; }
        abrirVisor(visiveis.indexOf(f));
    });

    // ----------------------------------------
    // Escolher e salvar (na hora; sem internet, guarda e envia depois)
    // ----------------------------------------
    const pendentes = new Map((() => { try { return JSON.parse(guarda.ler('pendentes')) || []; } catch { return []; } })());
    let enviando = null;

    function marcar(f, estado, comentario = f.c) {
        if (travada()) return false;
        const { inclusas, permite_extras, valor_extra } = dados.album;
        const n = com('sim').length;
        if (estado === 'sim' && f.e !== 'sim') {
            if (!permite_extras && n >= inclusas) { avisar(`Seu pacote tem ${plural(inclusas, 'foto', 'fotos')}. Tire uma para trocar.`); return false; }
            if (n === inclusas && Number(valor_extra)) avisar(`A partir desta, cada foto extra custa ${reais(valor_extra)}.`);
            else if (n + 1 === inclusas) avisar('Você completou as fotos do seu pacote!');
            navigator.vibrate?.(12);
        }
        f.e = estado;
        f.c = comentario || null;
        pendentes.set(f.id, { e: f.e, c: f.c });
        guarda.gravar('pendentes', JSON.stringify([...pendentes]));
        const el = document.querySelector(`.foto[data-id="${f.id}"]`);
        if (el) aparencia(el, f);
        numeros();
        enviarPendentes();
        return true;
    }

    function enviarPendentes() { return enviando ||= enviarFila().finally(() => { enviando = null; }); }

    async function enviarFila() {
        for (let falhas = 0; pendentes.size;) {
            const [id, p] = pendentes.entries().next().value;
            $('salvo').textContent = 'Salvando...';
            try {
                const r = await rpc('gal_marcar', { p_token: acesso, p_foto: id, p_estado: p.e, p_comentario: p.c });
                falhas = 0;
                if (pendentes.get(id) === p) pendentes.delete(id); // mudou no meio: envia de novo
                guarda.gravar('pendentes', JSON.stringify([...pendentes]));
                if (r.erro === 'acesso') { pendentes.clear(); telaEntrada('Álbum indisponível', ERROS.acesso, { ajuda: true }); return; }
                if (r.erro) { // enviada ou alterada em outro aparelho
                    pendentes.clear();
                    guarda.apagar('pendentes');
                    const d = await rpc('gal_dados', { p_token: acesso });
                    if (!d.erro) { document.querySelectorAll('dialog[open]').forEach(x => x.close()); abrirGaleria(d); avisar('Sua seleção foi atualizada em outro aparelho.'); }
                    return;
                }
            } catch {
                $('salvo').textContent = 'Sem internet: guardado neste aparelho';
                await new Promise(r => { const t = setTimeout(r, Math.min(30000, 2000 * 2 ** falhas++)); window.addEventListener('online', () => { clearTimeout(t); r(); }, { once: true }); });
            }
        }
        $('salvo').textContent = travada() ? '' : 'Tudo salvo';
    }

    // ----------------------------------------
    // Foto grande
    // ----------------------------------------
    const visor = $('visor'), palco = $('palco');
    let ordemVisor = [];

    function abrirVisor(i) {
        ordemVisor = visiveis.slice(); // nao pula fotos quando o filtro muda durante a escolha
        visor.showModal();
        mostrar(i);
    }

    async function mostrar(i) {
        if (i < 0 || i >= ordemVisor.length) return;
        atual = i;
        const f = ordemVisor[i], canvas = $('visCanvas');
        palco.classList.remove('zoom');
        $('comentForm').hidden = true;
        $('visNumero').textContent = `Foto ${f.n} · ${i + 1} de ${ordemVisor.length}`;
        $('visAntes').disabled = i === 0;
        $('visDepois').disabled = i === ordemVisor.length - 1;
        botoesVisor(f);
        $('visCarga').hidden = false;
        try {
            // A miniatura aparece na hora enquanto a maior carrega
            if (cacheImg.has(f.p)) await pintar(canvas, f.p, { urgente: true }).catch(() => {});
            else canvas.width = canvas.height = 1;
            if (ordemVisor[atual] !== f) return;
            await pintar(canvas, f.g, { urgente: true, assinar: true });
        } catch { if (ordemVisor[atual] === f) avisar('Não consegui abrir esta foto. Confira a internet.'); }
        if (ordemVisor[atual] !== f) return;
        $('visCarga').hidden = true;
        [i + 1, i + 2, i - 1].forEach(k => ordemVisor[k] && baixar(ordemVisor[k].g).catch(() => {}));
        // Guarda na memoria so as grandes que estao por perto
        ordemVisor.forEach((x, k) => { if (Math.abs(k - i) > 12) cacheImg.delete(x.g); });
    }

    function botoesVisor(f) {
        visor.querySelectorAll('[data-estado]').forEach(b => { b.classList.toggle('ativa', b.dataset.estado === f.e); b.setAttribute('aria-pressed', b.dataset.estado === f.e); });
        $('visComentar').classList.toggle('ativa', !!f.c);
        $('visComentar').hidden = travada() && !f.c;
    }

    function escolherNoVisor(estado) {
        const f = ordemVisor[atual], novo = f.e === estado ? null : estado;
        if (!marcar(f, novo)) return;
        botoesVisor(f);
        if (novo && $('visAuto').checked) {
            if (atual < ordemVisor.length - 1) setTimeout(() => { if (ordemVisor[atual] === f) mostrar(atual + 1); }, 260);
            else avisar('Essa era a última foto.');
        }
    }

    visor.querySelectorAll('[data-estado]').forEach(b => b.addEventListener('click', () => escolherNoVisor(b.dataset.estado)));
    $('visAntes').onclick = () => mostrar(atual - 1);
    $('visDepois').onclick = () => mostrar(atual + 1);
    $('visFechar').onclick = () => visor.close();
    visor.addEventListener('close', () => {
        const f = ordemVisor[atual];
        $('visCanvas').width = 1;
        $('visCanvas').dataset.quer = '';
        desenhar();
        document.querySelector(`.foto[data-id="${f?.id}"]`)?.scrollIntoView({ block: 'center' });
    });

    $('visComentar').onclick = () => {
        const form = $('comentForm'), f = ordemVisor[atual];
        if (travada()) return avisar(f.c);
        form.hidden = !form.hidden;
        if (!form.hidden) { $('comentTexto').value = f.c || ''; $('comentTexto').focus(); }
    };
    $('comentForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = ordemVisor[atual];
        marcar(f, f.e, $('comentTexto').value.trim());
        $('comentForm').hidden = true;
        botoesVisor(f);
        avisar(f.c ? 'Observação salva.' : 'Observação removida.');
    });

    // Gestos: deslizar troca, toque duplo amplia
    let toque = null, ultimoToque = 0;
    palco.addEventListener('pointerdown', (e) => { toque = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; });
    palco.addEventListener('pointerup', (e) => {
        if (!toque) return;
        const dx = e.clientX - toque.x, dy = e.clientY - toque.y;
        toque = null;
        if (!palco.classList.contains('zoom') && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) return mostrar(atual + (dx < 0 ? 1 : -1));
        if (Math.abs(dx) + Math.abs(dy) > 12) return;
        const agora = Date.now();
        if (agora - ultimoToque < 320) { ultimoToque = 0; ampliar(e); } else ultimoToque = agora;
    });
    palco.addEventListener('pointercancel', () => { toque = null; });
    function ampliar(e) {
        const r = $('visCanvas').getBoundingClientRect(), px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        if (palco.classList.toggle('zoom')) {
            const c = $('visCanvas');
            palco.scrollTo(c.offsetWidth * px - palco.clientWidth / 2, c.offsetHeight * py - palco.clientHeight / 2);
        }
    }

    document.addEventListener('keydown', (e) => {
        if (!visor.open || e.target.matches?.('textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
        const k = e.key.toLowerCase();
        const acao = { arrowleft: () => mostrar(atual - 1), arrowright: () => mostrar(atual + 1), q: () => escolherNoVisor('sim'), t: () => escolherNoVisor('talvez'), n: () => escolherNoVisor('nao') }[k];
        if (acao) { e.preventDefault(); acao(); }
    });

    // ----------------------------------------
    // Comparar duvidas, duas a duas
    // ----------------------------------------
    let par = [];
    const duelo = $('duelo');
    $('dueloConvite').onclick = () => { duelo.showModal(); proximoPar(); };
    $('dueloFechar').onclick = () => duelo.close();
    duelo.addEventListener('close', desenhar);

    function proximoPar() {
        const duvidas = com('talvez');
        if (duvidas.length < 2) { duelo.close(); if (dados) avisar(duvidas.length ? 'Sobrou só uma em dúvida.' : 'Todas as dúvidas resolvidas!'); return; }
        par = duvidas.slice(0, 2);
        $('dueloResta').textContent = `${duvidas.length} em dúvida`;
        ['dueloA', 'dueloB'].forEach((id, i) => {
            $(id).querySelector('span').textContent = par[i].n;
            const c = $(id).querySelector('canvas');
            c.width = c.height = 1;
            pintar(c, par[i].g, { urgente: true, assinar: true }).catch(() => avisar('Não consegui carregar uma das fotos.'));
        });
        duvidas.slice(2, 4).forEach(f => baixar(f.g).catch(() => {}));
    }
    const decidir = (a, b) => {
        // Descarta antes de escolher: libera vaga quando o pacote esta cheio
        const passos = [[par[0], a], [par[1], b]].sort((x, y) => (x[1] === 'sim') - (y[1] === 'sim'));
        if (passos.every(([f, e]) => marcar(f, e))) proximoPar();
        else duelo.close();
    };
    $('dueloA').onclick = () => decidir('sim', 'nao');
    $('dueloB').onclick = () => decidir('nao', 'sim');
    $('dueloDuas').onclick = () => decidir('sim', 'sim');
    $('dueloNenhuma').onclick = () => decidir('nao', 'nao');

    // ----------------------------------------
    // Revisar e enviar
    // ----------------------------------------
    const revisao = $('revisao');
    $('btnFinalizar').onclick = () => { $('revErro').textContent = ''; desenharRevisao(); revisao.showModal(); };
    $('revFechar').onclick = $('revVoltar').onclick = () => revisao.close();

    function desenharRevisao() {
        const sim = com('sim'), { inclusas, valor_extra } = dados.album, extras = Math.max(0, sim.length - inclusas), talvez = com('talvez').length;
        if (!sim.length) return revisao.close();
        $('revTitulo').textContent = `Você escolheu ${plural(sim.length, 'foto', 'fotos')}`;
        $('revFotos').replaceChildren(...sim.map(f => {
            const d = document.createElement('div'), c = document.createElement('canvas'), x = Object.assign(document.createElement('button'), { type: 'button', textContent: '✕' });
            x.setAttribute('aria-label', `Tirar foto ${f.n}`);
            x.onclick = () => { marcar(f, null); desenharRevisao(); };
            d.append(c, x);
            pintar(c, f.p).catch(() => {});
            return d;
        }));
        const linhas = [[`Inclusas no pacote`, `${Math.min(sim.length, inclusas)} de ${inclusas}`]];
        if (extras) linhas.push([`${plural(extras, 'foto extra', 'fotos extras')} × ${reais(valor_extra)}`, reais(extras * valor_extra)]);
        if (talvez) linhas.push(['Ainda em dúvida (não serão enviadas)', talvez]);
        linhas.push(['Valor a combinar', extras ? reais(extras * valor_extra) : 'Nada a pagar']);
        $('revConta').replaceChildren(...linhas.map(([a, b]) => { const d = document.createElement('div'); d.append(Object.assign(document.createElement('dt'), { textContent: a }), Object.assign(document.createElement('dd'), { textContent: b })); return d; }));
    }

    $('revEnviar').onclick = async () => {
        const b = $('revEnviar');
        b.disabled = true;
        b.textContent = 'Enviando...';
        $('revErro').textContent = '';
        try {
            if (!navigator.onLine) throw new Error('offline');
            await enviarPendentes();
            const r = await rpc('gal_finalizar', { p_token: acesso, p_mensagem: $('revMensagem').value });
            if (r.erro && r.erro !== 'finalizada') throw new Error(r.erro);
            const d = await rpc('gal_dados', { p_token: acesso });
            revisao.close();
            abrirGaleria(d);
            $('fimTexto').textContent = r.total ? `O João recebeu as suas ${plural(r.total, 'foto', 'fotos')}.${Number(r.valor_extras) ? ` As extras somam ${reais(r.valor_extras)}: ele vai combinar o pagamento com você.` : ''}` : 'O João já recebeu as suas escolhas.';
            $('fim').showModal();
        } catch { $('revErro').textContent = 'Não consegui enviar. Suas escolhas estão salvas: confira a internet e tente de novo.'; }
        finally { b.disabled = false; b.textContent = 'Enviar seleção'; }
    };
    $('fimOk').onclick = () => $('fim').close();

    // ----------------------------------------
    // Barreiras contra copia casual
    // ----------------------------------------
    ['contextmenu', 'dragstart', 'copy', 'cut'].forEach(ev => document.addEventListener(ev, (e) => { if (!e.target.closest?.('input, textarea')) e.preventDefault(); }));

    const cortina = $('cortina');
    function cobrir(sim) {
        if ($('galeria').hidden) return;
        cortina.hidden = !sim;
        if (!cortina.showPopover) return;
        // Acima ate das janelas abertas
        cortina.popover = 'manual';
        try { sim ? cortina.showPopover() : cortina.hidePopover(); } catch { /* ja esta assim */ }
    }
    if (matchMedia('(pointer: fine)').matches) {
        // Ferramentas de recorte tiram o foco da janela: a foto some antes
        window.addEventListener('blur', () => cobrir(true));
        window.addEventListener('focus', () => cobrir(false));
        document.addEventListener('keydown', (e) => {
            const k = e.key.toLowerCase();
            if ((e.ctrlKey || e.metaKey) && ['p', 's', 'u'].includes(k)) { e.preventDefault(); avisar('As fotos são protegidas.'); }
            if (k === 'printscreen' || (e.metaKey && e.shiftKey)) cobrir(true);
        }, true);
        document.addEventListener('keyup', (e) => {
            if (e.key === 'PrintScreen') { navigator.clipboard?.writeText('Fotos protegidas').catch(() => {}); cobrir(true); setTimeout(() => document.hasFocus() && cobrir(false), 1500); }
            else if (['Meta', 'Shift'].includes(e.key) && document.hasFocus()) cobrir(false);
        }, true);
    }
    document.addEventListener('visibilitychange', () => cobrir(document.hidden));
    window.addEventListener('beforeprint', () => cobrir(true));
    window.addEventListener('afterprint', () => cobrir(false));

    iniciar();
})();
