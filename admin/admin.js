// ========================================
// PAINEL ADMIN - NUCLEO E MODULOS SIMPLES
// ========================================

// ========================================
// NAVEGACAO: cada area tem endereco proprio (#clientes, #fotografia...)
// ========================================
function openPanel(panelId, { semCarregar = false } = {}) {
    const alvo = document.getElementById('panel-' + panelId);
    if (!alvo) return closePanel();
    document.querySelectorAll('.panel-overlay.active').forEach(p => p.classList.remove('active'));
    alvo.classList.add('active');
    document.getElementById('dashboardHome').hidden = true;
    marcarMenu(panelId);
    if (location.hash !== '#' + panelId) history.pushState(null, '', '#' + panelId);
    window.scrollTo(0, 0);
    if (!semCarregar) loadPanelData(panelId);
}

function closePanel() {
    document.querySelectorAll('.panel-overlay.active').forEach(p => p.classList.remove('active'));
    document.getElementById('dashboardHome').hidden = false;
    marcarMenu('inicio');
    if (location.hash) history.pushState(null, '', location.pathname);
    window.scrollTo(0, 0);
    loadDashboardStats();
}

function marcarMenu(id) {
    document.querySelectorAll('.menu [data-panel]').forEach(b => {
        const ativo = b.dataset.panel === id;
        b.classList.toggle('ativo', ativo);
        ativo ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    });
    document.body.classList.remove('menu-aberto');
}

document.querySelectorAll('[data-panel]').forEach(b => b.addEventListener('click', () =>
    b.dataset.panel === 'inicio' ? closePanel() : openPanel(b.dataset.panel)));
document.getElementById('menuBotao').addEventListener('click', () => document.body.classList.toggle('menu-aberto'));
document.getElementById('menuFundo').addEventListener('click', () => document.body.classList.remove('menu-aberto'));
const irParaEndereco = () => location.hash.length > 1 ? openPanel(location.hash.slice(1)) : closePanel();
window.addEventListener('popstate', () => { closeModal(true); irParaEndereco(); });

document.getElementById('logoutBtn').addEventListener('click', async () => {
    const enviando = typeof envio !== 'undefined' && envio.rodando;
    if (!await confirmar(enviando ? 'Há fotos sendo enviadas. Sair agora interrompe o envio. Sair mesmo assim?' : 'Sair do painel?', { ok: 'Sair' })) return;
    await supabase.auth.signOut();
    window.location.href = 'admin-login.html';
});

// ========================================
// JANELAS
// Nao fecham ao clicar fora. Com algo preenchido, pedem confirmacao.
// ========================================
const modal = { alterado: false, travado: '' };

function openModal(title, bodyHTML, { largura = '' } = {}) {
    modal.alterado = false;
    modal.travado = '';
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = bodyHTML;
    document.getElementById('modalBox').className = 'modal-box ' + largura;
    document.getElementById('modalOverlay').classList.add('active');
    document.body.classList.add('com-modal');
    document.getElementById('modalBody').scrollTop = 0;
    if (matchMedia('(pointer: fine)').matches) document.querySelector('#modalBody input:not([type=hidden]):not([hidden]):not([readonly]), #modalBody textarea')?.focus();
}

async function closeModal(forcar = false) {
    if (!document.getElementById('modalOverlay').classList.contains('active')) return;
    if (!forcar && modal.travado && !await confirmar(modal.travado, { ok: 'Interromper', perigo: true })) return;
    if (!forcar && !modal.travado && modal.alterado && !await confirmar('Você tem alterações que não foram salvas. Descartar?', { ok: 'Descartar' })) return;
    document.getElementById('modalOverlay').classList.remove('active');
    document.body.classList.remove('com-modal');
    document.dispatchEvent(new CustomEvent('modal-fechou'));
    // Libera a memoria das previas
    document.querySelectorAll('#modalBody img[src^="blob:"]:not([data-prova])').forEach(i => URL.revokeObjectURL(i.src));
    document.getElementById('modalBody').innerHTML = '';
    modal.alterado = false;
    modal.travado = '';
}

const modalMarcarAlterado = () => { modal.alterado = true; };
document.getElementById('modalBody').addEventListener('input', modalMarcarAlterado);
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) closeModal();
});
window.addEventListener('beforeunload', (e) => { if (modal.travado) { e.preventDefault(); e.returnValue = ''; } });

// Pergunta com a cara do painel. Devolve true ou false.
function confirmar(texto, { ok = 'Confirmar', perigo = false } = {}) {
    return new Promise((responder) => {
        const d = document.createElement('dialog');
        d.className = 'confirma';
        d.innerHTML = `<p></p><div class="form-actions"><button type="button" class="btn-cancel">Cancelar</button><button type="button" class="btn-submit ${perigo ? 'perigo' : ''}"></button></div>`;
        d.querySelector('p').textContent = texto;
        const [nao, sim] = d.querySelectorAll('button');
        sim.textContent = ok;
        nao.onclick = () => d.close();
        sim.onclick = () => d.close('sim');
        d.onclose = () => { d.remove(); responder(d.returnValue === 'sim'); };
        document.body.appendChild(d);
        d.showModal();
        (perigo ? nao : sim).focus();
    });
}

// ========================================
// AVISOS E ERROS
// ========================================
function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = 'toast-msg' + (type === 'error' ? ' error' : '');
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const icone = document.createElement('i');
    icone.className = `fas fa-${type === 'error' ? 'exclamation-circle' : 'check-circle'}`;
    toast.append(icone, document.createTextNode(message));
    document.getElementById('toastContainer').appendChild(toast);
    setTimeout(() => { toast.classList.add('saindo'); setTimeout(() => toast.remove(), 300); }, type === 'error' ? 6000 : 3500);
}

function erroAmigavel(e) {
    const m = String(e?.message || e || '');
    if (e?.code === '42P01' || e?.code === 'PGRST205' || e?.code === 'PGRST202' || /Bucket not found/i.test(m)) return 'Falta rodar um arquivo SQL no Supabase para usar esta área.';
    if (e?.code === '23505') return 'Já existe um cadastro com esses dados.';
    if (e?.code === '42501' || /row-level security/i.test(m)) return 'Sua sessão não tem permissão. Saia e entre de novo.';
    if (/JWT|token is expired/i.test(m)) return 'Sua sessão expirou. Entre de novo no painel.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
    return m || 'Algo deu errado. Tente de novo.';
}

// O Supabase devolve o erro em vez de lancar: sem isto, falhas passavam como sucesso
function exigir(r) { if (r.error) throw r.error; return r.data; }
async function falhou(consulta) {
    const { error } = await consulta;
    if (error) showToast(erroAmigavel(error), 'error');
    return !!error;
}

const carregandoHTML = () => '<div class="carregando"><i class="fas fa-circle-notch fa-spin"></i> Carregando</div>';
const erroHTML = (e, tentar, sql) => `<div class="vazio erro"><i class="fas fa-plug-circle-xmark"></i><h3>Não consegui carregar</h3>
    <p>${esc(erroAmigavel(e))}${sql && /SQL/.test(erroAmigavel(e)) ? ` O arquivo é <b class="mono">supabase/${sql}</b>.` : ''}</p>
    <button type="button" class="btn-cancel" onclick="${tentar}"><i class="fas fa-rotate-right"></i> Tentar de novo</button></div>`;

function falhaAoCarregar(id, e, tentar) {
    console.error(e);
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = el.tagName === 'TBODY' ? `<tr><td colspan="9">${erroHTML(e, tentar)}</td></tr>` : erroHTML(e, tentar);
}

// ========================================
// FORMATOS
// ========================================
function formatCurrency(value) {
    return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// Datas sem hora (2026-12-01) sao do calendario: sem isto apareciam um dia antes
function formatDate(v) {
    if (!v) return '-';
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T12:00:00' : v);
    return isNaN(d) ? '-' : d.toLocaleDateString('pt-BR');
}

const dataLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function formatarQuando(v) {
    const min = Math.round((Date.now() - new Date(v)) / 60000);
    if (min < 2) return 'agora';
    if (min < 60) return `há ${min} min`;
    if (min < 1440) return `há ${Math.floor(min / 60)} h`;
    return formatDate(v);
}

function formatarTelefone(t) {
    const n = String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    return n.length < 10 ? (t || '') : `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}`;
}

function foneWhatsApp(t) {
    const n = String(t || '').replace(/\D/g, '');
    return n.length <= 11 ? '55' + n : n;
}

// Escapa texto vindo do banco antes de colocar em innerHTML (evita XSS)
function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

async function copyToClipboard(text, aviso = 'Link copiado!') {
    try {
        await navigator.clipboard.writeText(text);
        showToast(aviso);
    } catch { showToast('O navegador não deixou copiar. Selecione o texto e use Ctrl+C.', 'error'); }
}

// ========================================
// CARREGAR CADA AREA
// ========================================
function loadPanelData(panel) {
    ({
        briefings: () => loadBriefings(), roteirista: () => loadRoteirista(), pagamentos: () => loadPagamentos(),
        roleta: () => loadRoletaLeads(), clientes: () => loadClientes(), projetos: () => loadProjetos(),
        orcamentos: () => loadOrcamentos(), fotografia: () => loadGalerias(), entregas: () => loadEntregas(),
        backgrounds: () => loadBackgrounds(), cadastros: () => loadCadastros(), financeiro: () => loadFinanceiro(),
        portfolio: () => loadPortfolio(), depoimentos: () => loadDepoimentos(), configuracoes: () => loadConfiguracoes()
    })[panel]?.();
}

// ========================================
// INICIO
// ========================================
async function loadDashboardStats() {
    const hoje = new Date();
    const de = dataLocal(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), ate = dataLocal(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0));
    const contar = (q) => q.then(r => r.error ? '-' : r.count || 0);
    const por = (id, v) => { document.getElementById(id).textContent = v; };
    const cab = { count: 'exact', head: true };
    contar(supabase.from('usuarios').select('*', cab)).then(n => por('statClientes', n));
    contar(supabase.from('projetos').select('*', cab).eq('status', 'em_andamento')).then(n => por('statProjetos', n));
    contar(supabase.from('gal_albuns').select('*', cab).eq('status', 'publicado')).then(n => por('statFotos', n));
    supabase.from('transacoes').select('valor').eq('tipo', 'receita').gte('data', de).lte('data', ate)
        .then(({ data, error }) => por('statReceita', error ? '-' : formatCurrency(data.reduce((s, r) => s + Number(r.valor), 0))));

    const el = document.getElementById('inicioSelecoes');
    const { data, error } = await supabase.from('gal_clientes').select('id, nome, status, total_escolhidas, valor_extras, ultimo_acesso, album_id, gal_albuns(titulo)').order('ultimo_acesso', { ascending: false }).limit(6);
    el.innerHTML = error || !data.length
        ? '<p class="empty">Quando seus clientes começarem a escolher fotos, você acompanha por aqui.</p>'
        : data.map(c => `<button type="button" class="atividade" onclick="irParaSelecoes('${c.album_id}')"><span class="bolinha ${c.status === 'finalizada' ? 'ok' : ''}"></span>
            <span><b>${esc(c.nome)}</b> ${c.status === 'finalizada' ? `finalizou com ${c.total_escolhidas} fotos${Number(c.valor_extras) ? ` e ${formatCurrency(c.valor_extras)} em extras` : ''}` : 'está escolhendo'}<small>${esc(c.gal_albuns?.titulo || '')} · ${formatarQuando(c.ultimo_acesso)}</small></span></button>`).join('');
}

async function irParaSelecoes(albumId) {
    await abrirAlbum(albumId);
    if (galeria.album) trocarAba('clientes');
}

// ========================================
// CLIENTES CRUD
// ========================================
async function loadClientes() {
    try {
        const [{ data, error }, selecoes] = await Promise.all([
            supabase.from('usuarios').select('*').order('nome_completo'),
            supabase.from('gal_clientes').select('usuario_id, album_id, status, gal_albuns(titulo)').order('created_at', { ascending: false })
        ]);
        if (error) throw error;
        // Um botao por album, mesmo que a pessoa tenha entrado mais de uma vez
        const albuns = {};
        (selecoes.data || []).forEach(s => { if (s.usuario_id) ((albuns[s.usuario_id] ||= {})[s.album_id] ||= s); });
        const tbody = document.getElementById('clientesTableBody');
        if (!data || data.length === 0) { tbody.innerHTML = '<tr><td colspan="5" class="empty">Nenhum cliente cadastrado</td></tr>'; return; }
        tbody.innerHTML = data.map(c => `<tr>
            <td><b>${esc(c.nome_completo || '-')}</b>${c.origem ? `<small>${esc(c.origem)}</small>` : ''}</td>
            <td>${c.telefone ? `<a class="link-wpp" href="https://wa.me/${foneWhatsApp(c.telefone)}" target="_blank" rel="noopener"><i class="fab fa-whatsapp"></i> ${esc(formatarTelefone(c.telefone))}</a>` : ''}${c.email ? `<small>${esc(c.email)}</small>` : ''}${c.telefone || c.email ? '' : '-'}</td>
            <td>${esc(c.empresa || '-')}</td>
            <td>${Object.values(albuns[c.id] || {}).map(s => `<button type="button" class="btn-tabela" onclick="irParaSelecoes('${s.album_id}')"><i class="fas fa-${s.status === 'finalizada' ? 'check' : 'images'}"></i> ${esc(s.gal_albuns?.titulo || 'Álbum')}</button>`).join(' ') || '-'}</td>
            <td>
                <button class="tbl-btn" onclick="openEditClientModal('${c.id}')" aria-label="Editar" title="Editar"><i class="fas fa-edit"></i></button>
                <button class="tbl-btn danger" onclick="deleteClient('${c.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
            </td>
        </tr>`).join('');
    } catch (e) { falhaAoCarregar('clientesTableBody', e, 'loadClientes()'); }
}

function openAddClientModal() {
    openModal('Novo Cliente', `<form class="modal-form" onsubmit="saveClient(event)">
        <input type="hidden" id="clientId" value="">
        <div class="form-group"><label>Nome Completo</label><input type="text" id="clientNome" required placeholder="Nome do cliente"></div>
        <div class="form-row">
            <div class="form-group"><label>Email</label><input type="email" id="clientEmail" placeholder="email@exemplo.com"></div>
            <div class="form-group"><label>Telefone</label><input type="text" id="clientTelefone" placeholder="(11) 99999-9999"></div>
        </div>
        <div class="form-group"><label>Empresa</label><input type="text" id="clientEmpresa" placeholder="Empresa"></div>
        <div class="form-row">
            <div class="form-group">
                <label>Senha de Acesso</label>
                <input type="password" id="clientSenha" placeholder="Minimo 6 caracteres" autocomplete="new-password">
                <small style="color:var(--texto-2);font-size:0.72rem;margin-top:0.3rem;display:block;">Deixe em branco para nao criar login</small>
            </div>
            <div class="form-group">
                <label>Confirmar Senha</label>
                <input type="password" id="clientSenhaConf" placeholder="Repita a senha" autocomplete="new-password">
            </div>
        </div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function openEditClientModal(id) {
    const { data: c, error } = await supabase.from('usuarios').select('*').eq('id', id).single();
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    openModal('Editar Cliente', `<form class="modal-form" onsubmit="saveClient(event)">
        <input type="hidden" id="clientId" value="${c.id}">
        <div class="form-group"><label>Nome Completo</label><input type="text" id="clientNome" required value="${esc(c.nome_completo||'')}"></div>
        <div class="form-row">
            <div class="form-group"><label>Email</label><input type="email" id="clientEmail" value="${esc(c.email||'')}"></div>
            <div class="form-group"><label>Telefone</label><input type="text" id="clientTelefone" value="${esc(c.telefone||'')}"></div>
        </div>
        <div class="form-group"><label>Empresa</label><input type="text" id="clientEmpresa" value="${esc(c.empresa||'')}"></div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function saveClient(e) {
    e.preventDefault();
    const id = document.getElementById('clientId').value;
    const nome = document.getElementById('clientNome').value;
    const email = document.getElementById('clientEmail').value.trim() || null;
    const telefone = document.getElementById('clientTelefone').value;
    const empresa = document.getElementById('clientEmpresa').value;
    const senha = document.getElementById('clientSenha') ? document.getElementById('clientSenha').value : '';
    const senhaConf = document.getElementById('clientSenhaConf') ? document.getElementById('clientSenhaConf').value : '';

    // Validar senha se preenchida
    if (senha && !email) { showToast('Para criar o login, informe o e-mail.', 'error'); return; }
    if (senha && senha.length < 6) { showToast('Senha deve ter no mínimo 6 caracteres', 'error'); return; }
    if (senha && senha !== senhaConf) { showToast('As senhas nao coincidem', 'error'); return; }

    try {
        if (id) {
            // Editar — apenas atualiza a tabela usuarios
            const { error } = await supabase.from('usuarios').update({ nome_completo: nome, email, telefone, empresa }).eq('id', id);
            if (error) throw error;
            showToast('Cliente atualizado!');
        } else {
            // Novo cliente
            if (senha) {
                // Criar com login: signUp num cliente separado, sem salvar sessao,
                // para o admin nao ser deslogado/trocado pelo cliente novo
                const signupClient = supabaseSDK.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
                    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'jvc-signup-temp' }
                });
                const { data: authData, error: authError } = await signupClient.auth.signUp({
                    email: email,
                    password: senha,
                    // Lidos pelo trigger handle_new_user, que cria a linha em usuarios
                    options: { data: { nome_completo: nome, telefone, empresa: empresa || '' } }
                });
                if (authError) throw authError;

                const userId = authData.user.id;

                // Salvar dados na tabela usuarios
                const { error: dbError } = await supabase.from('usuarios').upsert([{
                    id: userId,
                    email,
                    nome_completo: nome,
                    telefone,
                    empresa: empresa || ''
                }], { onConflict: 'id', ignoreDuplicates: true });
                if (dbError) throw dbError;

                showToast('Cliente criado com login!');
            } else {
                // Criar sem login — apenas salva no banco
                const { error } = await supabase.from('usuarios').insert([{ nome_completo: nome, email, telefone, empresa: empresa || '' }]);
                if (error) throw error;
                showToast('Cliente adicionado (sem login)!');
            }
        }
        closeModal(true);
        loadClientes();
        loadDashboardStats();
    } catch (error) {
        showToast(erroAmigavel(error), 'error');
    }
}

async function deleteClient(id) {
    if (!await confirmar('Excluir este cliente? As seleções de fotos dele continuam salvas nos álbuns.', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('usuarios').delete().eq('id', id))) return;
    showToast('Cliente excluido!'); loadClientes(); loadDashboardStats();
}

// ========================================
// PROJETOS CRUD
// ========================================
async function loadProjetos() {
    try {
        const { data, error } = await supabase.from('projetos').select('*, usuarios(nome_completo)').order('created_at', { ascending: false });
        if (error) throw error;
        const tbody = document.getElementById('projetosTableBody');
        if (!data || data.length === 0) { tbody.innerHTML = '<tr><td colspan="6" class="empty">Nenhum projeto</td></tr>'; return; }
        const statusMap = { 'aguardando':'<span class="badge badge-warning">Aguardando</span>', 'em_andamento':'<span class="badge badge-info">Em Andamento</span>', 'em_revisao':'<span class="badge badge-purple">Em Revisao</span>', 'concluido':'<span class="badge badge-success">Concluido</span>' };
        tbody.innerHTML = data.map(p => `<tr>
            <td>${esc(p.titulo || '-')}</td>
            <td>${esc(p.usuarios?.nome_completo || '-')}</td>
            <td>${statusMap[p.status] || p.status}</td>
            <td><div class="progress-mini"><div class="progress-mini-fill" style="width:${p.progresso||0}%"></div></div><small>${p.progresso||0}%</small></td>
            <td>${formatDate(p.data_inicio || p.created_at)}</td>
            <td>
                <button class="tbl-btn" onclick="openEditProjectModal('${p.id}')" aria-label="Editar" title="Editar"><i class="fas fa-edit"></i></button>
                <button class="tbl-btn danger" onclick="deleteProject('${p.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
            </td>
        </tr>`).join('');
    } catch (e) { falhaAoCarregar('projetosTableBody', e, 'loadProjetos()'); }
}

async function getClientesOptions(selectedId) {
    const { data } = await supabase.from('usuarios').select('id, nome_completo').order('nome_completo');
    return (data || []).map(c => `<option value="${c.id}" ${c.id===selectedId?'selected':''}>${esc(c.nome_completo||c.id)}</option>`).join('');
}

async function openAddProjectModal() {
    const opts = await getClientesOptions();
    openModal('Novo Projeto', `<form class="modal-form" onsubmit="saveProject(event)">
        <input type="hidden" id="projectId" value="">
        <div class="form-group"><label>Titulo</label><input type="text" id="projectTitulo" required placeholder="Nome do projeto"></div>
        <div class="form-row">
            <div class="form-group"><label>Cliente</label><select id="projectCliente" required><option value="">Selecione...</option>${opts}</select></div>
            <div class="form-group"><label>Status</label><select id="projectStatus"><option value="aguardando">Aguardando</option><option value="em_andamento">Em Andamento</option><option value="em_revisao">Em Revisao</option><option value="concluido">Concluido</option></select></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label>Progresso (%)</label><input type="number" id="projectProgresso" min="0" max="100" value="0"></div>
            <div class="form-group"><label>Data Inicio</label><input type="date" id="projectDataInicio"></div>
        </div>
        <div class="form-group"><label>Descricao</label><textarea id="projectDescricao" rows="3" placeholder="Descricao..."></textarea></div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function openEditProjectModal(id) {
    const { data: p, error } = await supabase.from('projetos').select('*').eq('id', id).single();
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    const opts = await getClientesOptions(p.cliente_id);
    openModal('Editar Projeto', `<form class="modal-form" onsubmit="saveProject(event)">
        <input type="hidden" id="projectId" value="${p.id}">
        <div class="form-group"><label>Titulo</label><input type="text" id="projectTitulo" required value="${esc(p.titulo)}"></div>
        <div class="form-row">
            <div class="form-group"><label>Cliente</label><select id="projectCliente" required><option value="">Selecione...</option>${opts}</select></div>
            <div class="form-group"><label>Status</label><select id="projectStatus"><option value="aguardando" ${p.status==='aguardando'?'selected':''}>Aguardando</option><option value="em_andamento" ${p.status==='em_andamento'?'selected':''}>Em Andamento</option><option value="em_revisao" ${p.status==='em_revisao'?'selected':''}>Em Revisao</option><option value="concluido" ${p.status==='concluido'?'selected':''}>Concluido</option></select></div>
        </div>
        <div class="form-row">
            <div class="form-group"><label>Progresso (%)</label><input type="number" id="projectProgresso" min="0" max="100" value="${p.progresso||0}"></div>
            <div class="form-group"><label>Data Inicio</label><input type="date" id="projectDataInicio" value="${p.data_inicio||''}"></div>
        </div>
        <div class="form-group"><label>Descricao</label><textarea id="projectDescricao" rows="3">${esc(p.descricao)}</textarea></div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function saveProject(e) {
    e.preventDefault();
    const id = document.getElementById('projectId').value;
    const payload = { titulo: document.getElementById('projectTitulo').value, cliente_id: document.getElementById('projectCliente').value, status: document.getElementById('projectStatus').value, progresso: parseInt(document.getElementById('projectProgresso').value)||0, data_inicio: document.getElementById('projectDataInicio').value||null, descricao: document.getElementById('projectDescricao').value };
    try {
        if (id) { exigir(await supabase.from('projetos').update(payload).eq('id', id)); showToast('Projeto atualizado!'); }
        else { exigir(await supabase.from('projetos').insert([payload])); showToast('Projeto criado!'); }
        closeModal(true); loadProjetos(); loadDashboardStats();
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function deleteProject(id) {
    if (!await confirmar('Excluir este projeto?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('projetos').delete().eq('id', id))) return;
    showToast('Projeto excluido!'); loadProjetos(); loadDashboardStats();
}

// ========================================
// ORCAMENTOS
// ========================================
async function loadOrcamentos() {
    try {
        const { data, error } = await supabase.from('orcamentos').select('*').order('created_at', { ascending: false });
        if (error) throw error;
        const tbody = document.getElementById('orcamentosTableBody');
        if (!data || data.length === 0) { tbody.innerHTML = '<tr><td colspan="6" class="empty">Nenhum orcamento</td></tr>'; return; }
        const statusMap = { 'pending':'<span class="badge badge-warning">Pendente</span>', 'accepted':'<span class="badge badge-success">Aprovado</span>', 'expired':'<span class="badge badge-danger">Expirado</span>' };
        tbody.innerHTML = data.map(o => {
            const isExpired = new Date(o.expires_at) < new Date() && o.status !== 'accepted';
            const status = isExpired ? statusMap['expired'] : (statusMap[o.status] || o.status);
            const link = `${window.location.origin}/orcamentos/?id=${o.id}`;
            return `<tr>
                <td>${esc(o.project_title || '-')}</td>
                <td>${esc(o.client_name || '-')}</td>
                <td>${formatCurrency(o.total)}</td>
                <td>${status}</td>
                <td>${formatDate(o.created_at)}</td>
                <td>
                    <button class="tbl-btn" onclick="copyToClipboard('${link}')" title="Copiar link"><i class="fas fa-link"></i></button>
                    <a href="${link}" target="_blank" class="tbl-btn" title="Abrir"><i class="fas fa-external-link-alt"></i></a>
                    <button class="tbl-btn danger" onclick="deleteOrcamento('${o.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
                </td>
            </tr>`;
        }).join('');
    } catch (e) { falhaAoCarregar('orcamentosTableBody', e, 'loadOrcamentos()'); }
}

async function deleteOrcamento(id) {
    if (!await confirmar('Excluir este orcamento?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('orcamentos').delete().eq('id', id))) return;
    showToast('Orcamento excluido!'); loadOrcamentos();
}

// ========================================
// FINANCEIRO CRUD
// ========================================
async function loadFinanceiro() {
    try {
        const { data, error } = await supabase.from('transacoes').select('*').order('data', { ascending: false });
        if (error) throw error;
        let totalR = 0, totalD = 0;
        const tbody = document.getElementById('financeiroTableBody');
        if (!data || data.length === 0) { tbody.innerHTML = '<tr><td colspan="7" class="empty">Nenhuma transacao</td></tr>'; }
        else {
            tbody.innerHTML = data.map(t => {
                if (t.tipo === 'receita') totalR += Number(t.valor); else totalD += Number(t.valor);
                return `<tr>
                    <td>${formatDate(t.data)}</td>
                    <td>${t.tipo==='receita'?'<span class="badge badge-success">Receita</span>':'<span class="badge badge-danger">Despesa</span>'}</td>
                    <td>${esc(t.descricao||'-')}</td>
                    <td>${esc(t.categoria||'-')}</td>
                    <td>${esc(t.metodo_pagamento||'-')}</td>
                    <td>${formatCurrency(t.valor)}</td>
                    <td>
                        <button class="tbl-btn" onclick="openEditTransactionModal('${t.id}')" aria-label="Editar" title="Editar"><i class="fas fa-edit"></i></button>
                        <button class="tbl-btn danger" onclick="deleteTransaction('${t.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
                    </td>
                </tr>`;
            }).join('');
        }
        document.getElementById('totalReceitas').textContent = formatCurrency(totalR);
        document.getElementById('totalDespesas').textContent = formatCurrency(totalD);
        document.getElementById('saldoLiquido').textContent = formatCurrency(totalR - totalD);
    } catch (e) { falhaAoCarregar('financeiroTableBody', e, 'loadFinanceiro()'); }
}

function openAddTransactionModal(tipo) {
    const cats = tipo==='receita' ? ['Ensaio Fotografico','Fotos Extras','Edicao','Produtos','Outros'] : ['Equipamento','Software','Marketing','Transporte','Educacao','Estudio','Outros'];
    const metodos = ['PIX','Cartao Credito','Cartao Debito','Transferencia','Dinheiro','Boleto'];
    openModal(`Nova ${tipo==='receita'?'Receita':'Despesa'}`, `<form class="modal-form" onsubmit="saveTransaction(event)">
        <input type="hidden" id="transId" value=""><input type="hidden" id="transTipo" value="${tipo}">
        <div class="form-row">
            <div class="form-group"><label>Valor (R$)</label><input type="number" id="transValor" step="0.01" min="0" required placeholder="0.00"></div>
            <div class="form-group"><label>Data</label><input type="date" id="transData" required value="${dataLocal()}"></div>
        </div>
        <div class="form-group"><label>Descricao</label><input type="text" id="transDescricao" required placeholder="Descricao"></div>
        <div class="form-row">
            <div class="form-group"><label>Categoria</label><select id="transCategoria">${cats.map(c=>`<option value="${c}">${c}</option>`).join('')}</select></div>
            <div class="form-group"><label>Metodo</label><select id="transMetodo">${metodos.map(m=>`<option value="${m}">${m}</option>`).join('')}</select></div>
        </div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function openEditTransactionModal(id) {
    const { data: t, error } = await supabase.from('transacoes').select('*').eq('id', id).single();
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    const cats = t.tipo==='receita' ? ['Ensaio Fotografico','Fotos Extras','Edicao','Produtos','Outros'] : ['Equipamento','Software','Marketing','Transporte','Educacao','Estudio','Outros'];
    const metodos = ['PIX','Cartao Credito','Cartao Debito','Transferencia','Dinheiro','Boleto'];
    openModal(`Editar ${t.tipo==='receita'?'Receita':'Despesa'}`, `<form class="modal-form" onsubmit="saveTransaction(event)">
        <input type="hidden" id="transId" value="${t.id}"><input type="hidden" id="transTipo" value="${t.tipo}">
        <div class="form-row">
            <div class="form-group"><label>Valor (R$)</label><input type="number" id="transValor" step="0.01" min="0" required value="${t.valor}"></div>
            <div class="form-group"><label>Data</label><input type="date" id="transData" required value="${t.data||''}"></div>
        </div>
        <div class="form-group"><label>Descricao</label><input type="text" id="transDescricao" required value="${esc(t.descricao)}"></div>
        <div class="form-row">
            <div class="form-group"><label>Categoria</label><select id="transCategoria">${cats.map(c=>`<option value="${c}" ${c===t.categoria?'selected':''}>${c}</option>`).join('')}</select></div>
            <div class="form-group"><label>Metodo</label><select id="transMetodo">${metodos.map(m=>`<option value="${m}" ${m===t.metodo_pagamento?'selected':''}>${m}</option>`).join('')}</select></div>
        </div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function saveTransaction(e) {
    e.preventDefault();
    const id = document.getElementById('transId').value;
    const payload = { tipo: document.getElementById('transTipo').value, valor: parseFloat(document.getElementById('transValor').value), data: document.getElementById('transData').value, descricao: document.getElementById('transDescricao').value, categoria: document.getElementById('transCategoria').value, metodo_pagamento: document.getElementById('transMetodo').value };
    try {
        if (id) { exigir(await supabase.from('transacoes').update(payload).eq('id', id)); showToast('Transacao atualizada!'); }
        else { exigir(await supabase.from('transacoes').insert([payload])); showToast('Transacao registrada!'); }
        closeModal(true); loadFinanceiro(); loadDashboardStats();
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function deleteTransaction(id) {
    if (!await confirmar('Excluir transacao?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('transacoes').delete().eq('id', id))) return;
    showToast('Excluida!'); loadFinanceiro(); loadDashboardStats();
}

// ========================================
// PORTFOLIO CRUD
// ========================================
async function loadPortfolio() {
    try {
        const { data, error } = await supabase.from('portfolio').select('*').order('created_at', { ascending: false });
        if (error) throw error;
        const tbody = document.getElementById('portfolioTableBody');
        if (!data || data.length === 0) { tbody.innerHTML = '<tr><td colspan="5" class="empty">Nenhum item</td></tr>'; return; }
        tbody.innerHTML = data.map(item => `<tr>
            <td>${esc(item.titulo||'-')}</td>
            <td>${esc(item.categoria||'-')}</td>
            <td>${item.destaque?'<i class="fas fa-star" style="color:var(--ambar)"></i>':'-'}</td>
            <td>${formatDate(item.created_at)}</td>
            <td>
                <button class="tbl-btn" onclick="openEditPortfolioModal('${item.id}')" aria-label="Editar" title="Editar"><i class="fas fa-edit"></i></button>
                <button class="tbl-btn danger" onclick="deletePortfolio('${item.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
            </td>
        </tr>`).join('');
    } catch (e) { falhaAoCarregar('portfolioTableBody', e, 'loadPortfolio()'); }
}

function openAddPortfolioModal() {
    openModal('Novo Item', `<form class="modal-form" onsubmit="savePortfolio(event)">
        <input type="hidden" id="portfolioId" value="">
        <div class="form-group"><label>Titulo</label><input type="text" id="portfolioTitulo" required placeholder="Titulo do trabalho"></div>
        <div class="form-row">
            <div class="form-group"><label>Categoria</label><select id="portfolioCategoria"><option value="corporativa">Corporativa</option><option value="ensaio-pessoal">Ensaio Pessoal</option><option value="eventos">Eventos</option><option value="produto">Produto</option><option value="outros">Outros</option></select></div>
            <div class="form-group"><label>Destaque</label><select id="portfolioDestaque"><option value="false">Nao</option><option value="true">Sim</option></select></div>
        </div>
        <div class="form-group"><label>URL da Imagem</label><input type="url" id="portfolioImagem" placeholder="https://..."></div>
        <div class="form-group"><label>Descricao</label><textarea id="portfolioDescricao" rows="3" placeholder="Descricao..."></textarea></div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function openEditPortfolioModal(id) {
    const { data: item, error } = await supabase.from('portfolio').select('*').eq('id', id).single();
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    openModal('Editar Item', `<form class="modal-form" onsubmit="savePortfolio(event)">
        <input type="hidden" id="portfolioId" value="${item.id}">
        <div class="form-group"><label>Titulo</label><input type="text" id="portfolioTitulo" required value="${esc(item.titulo)}"></div>
        <div class="form-row">
            <div class="form-group"><label>Categoria</label><select id="portfolioCategoria"><option value="corporativa" ${item.categoria==='corporativa'?'selected':''}>Corporativa</option><option value="ensaio-pessoal" ${item.categoria==='ensaio-pessoal'?'selected':''}>Ensaio Pessoal</option><option value="eventos" ${item.categoria==='eventos'?'selected':''}>Eventos</option><option value="produto" ${item.categoria==='produto'?'selected':''}>Produto</option><option value="outros" ${item.categoria==='outros'?'selected':''}>Outros</option></select></div>
            <div class="form-group"><label>Destaque</label><select id="portfolioDestaque"><option value="false" ${!item.destaque?'selected':''}>Nao</option><option value="true" ${item.destaque?'selected':''}>Sim</option></select></div>
        </div>
        <div class="form-group"><label>URL da Imagem</label><input type="url" id="portfolioImagem" value="${esc(item.imagem_url)}"></div>
        <div class="form-group"><label>Descricao</label><textarea id="portfolioDescricao" rows="3">${esc(item.descricao)}</textarea></div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function savePortfolio(e) {
    e.preventDefault();
    const id = document.getElementById('portfolioId').value;
    const payload = { titulo: document.getElementById('portfolioTitulo').value, categoria: document.getElementById('portfolioCategoria').value, destaque: document.getElementById('portfolioDestaque').value==='true', imagem_url: document.getElementById('portfolioImagem').value||null, descricao: document.getElementById('portfolioDescricao').value };
    try {
        if (id) { exigir(await supabase.from('portfolio').update(payload).eq('id', id)); showToast('Atualizado!'); }
        else { exigir(await supabase.from('portfolio').insert([payload])); showToast('Adicionado!'); }
        closeModal(true); loadPortfolio();
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function deletePortfolio(id) {
    if (!await confirmar('Excluir item?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('portfolio').delete().eq('id', id))) return;
    showToast('Excluido!'); loadPortfolio();
}

// ========================================
// DEPOIMENTOS CRUD
// ========================================
async function loadDepoimentos() {
    try {
        const { data, error } = await supabase.from('depoimentos').select('*').order('created_at', { ascending: false });
        if (error) throw error;
        const tbody = document.getElementById('depoimentosTableBody');
        if (!data || data.length === 0) { tbody.innerHTML = '<tr><td colspan="5" class="empty">Nenhum depoimento</td></tr>'; return; }
        tbody.innerHTML = data.map(d => `<tr>
            <td>${esc(d.nome||'-')}</td>
            <td>${esc(d.empresa||'-')}</td>
            <td>${esc((d.texto||'').substring(0,50))}${(d.texto||'').length>50?'...':''}</td>
            <td>${d.ativo?'<span class="badge badge-success">Ativo</span>':'<span class="badge badge-warning">Inativo</span>'}</td>
            <td>
                <button class="tbl-btn" onclick="openEditDepoimentoModal('${d.id}')" aria-label="Editar" title="Editar"><i class="fas fa-edit"></i></button>
                <button class="tbl-btn danger" onclick="deleteDepoimento('${d.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
            </td>
        </tr>`).join('');
    } catch (e) { falhaAoCarregar('depoimentosTableBody', e, 'loadDepoimentos()'); }
}

function openAddDepoimentoModal() {
    openModal('Novo Depoimento', `<form class="modal-form" onsubmit="saveDepoimento(event)">
        <input type="hidden" id="depoimentoId" value="">
        <div class="form-row">
            <div class="form-group"><label>Nome</label><input type="text" id="depoimentoNome" required placeholder="Nome"></div>
            <div class="form-group"><label>Empresa</label><input type="text" id="depoimentoEmpresa" placeholder="Empresa/Cargo"></div>
        </div>
        <div class="form-group"><label>Depoimento</label><textarea id="depoimentoTexto" rows="4" required placeholder="O que a pessoa disse..."></textarea></div>
        <div class="form-row">
            <div class="form-group"><label>Nota (1-5)</label><input type="number" id="depoimentoNota" min="1" max="5" value="5"></div>
            <div class="form-group"><label>Ativo</label><select id="depoimentoAtivo"><option value="true">Sim</option><option value="false">Nao</option></select></div>
        </div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function openEditDepoimentoModal(id) {
    const { data: d, error } = await supabase.from('depoimentos').select('*').eq('id', id).single();
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    openModal('Editar Depoimento', `<form class="modal-form" onsubmit="saveDepoimento(event)">
        <input type="hidden" id="depoimentoId" value="${d.id}">
        <div class="form-row">
            <div class="form-group"><label>Nome</label><input type="text" id="depoimentoNome" required value="${esc(d.nome)}"></div>
            <div class="form-group"><label>Empresa</label><input type="text" id="depoimentoEmpresa" value="${esc(d.empresa)}"></div>
        </div>
        <div class="form-group"><label>Depoimento</label><textarea id="depoimentoTexto" rows="4" required>${esc(d.texto)}</textarea></div>
        <div class="form-row">
            <div class="form-group"><label>Nota (1-5)</label><input type="number" id="depoimentoNota" min="1" max="5" value="${d.nota||5}"></div>
            <div class="form-group"><label>Ativo</label><select id="depoimentoAtivo"><option value="true" ${d.ativo?'selected':''}>Sim</option><option value="false" ${!d.ativo?'selected':''}>Nao</option></select></div>
        </div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit">Salvar</button></div>
    </form>`);
}

async function saveDepoimento(e) {
    e.preventDefault();
    const id = document.getElementById('depoimentoId').value;
    const payload = { nome: document.getElementById('depoimentoNome').value, empresa: document.getElementById('depoimentoEmpresa').value, texto: document.getElementById('depoimentoTexto').value, nota: parseInt(document.getElementById('depoimentoNota').value)||5, ativo: document.getElementById('depoimentoAtivo').value==='true' };
    try {
        if (id) { exigir(await supabase.from('depoimentos').update(payload).eq('id', id)); showToast('Atualizado!'); }
        else { exigir(await supabase.from('depoimentos').insert([payload])); showToast('Adicionado!'); }
        closeModal(true); loadDepoimentos();
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function deleteDepoimento(id) {
    if (!await confirmar('Excluir depoimento?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('depoimentos').delete().eq('id', id))) return;
    showToast('Excluido!'); loadDepoimentos();
}

// ========================================
// CONFIGURACOES
// ========================================
async function loadConfiguracoes() {
    try {
        const data = exigir(await supabase.from('configuracoes').select('*').limit(1).maybeSingle());
        if (!data) return;
        document.getElementById('configWhatsapp').value = data.whatsapp || '';
        document.getElementById('configEmail').value = data.email || '';
        document.getElementById('configInstagram').value = data.instagram || '';
        document.getElementById('configLinkedin').value = data.linkedin || '';
        document.getElementById('configTitulo').value = data.titulo || '';
        document.getElementById('configSubtitulo').value = data.subtitulo || '';
        document.getElementById('configSobre').value = data.sobre || '';
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function saveConfiguracoes() {
    const payload = { whatsapp: document.getElementById('configWhatsapp').value, email: document.getElementById('configEmail').value, instagram: document.getElementById('configInstagram').value, linkedin: document.getElementById('configLinkedin').value, titulo: document.getElementById('configTitulo').value, subtitulo: document.getElementById('configSubtitulo').value, sobre: document.getElementById('configSobre').value };
    try {
        const existing = exigir(await supabase.from('configuracoes').select('id').limit(1).maybeSingle());
        if (existing) { exigir(await supabase.from('configuracoes').update(payload).eq('id', existing.id)); }
        else { exigir(await supabase.from('configuracoes').insert([payload])); }
        showToast('Configuracoes salvas!');
    } catch (e) { showToast(erroAmigavel(e), 'error'); }
}

// ========================================
// ENVIO AO CLOUDINARY (entregas e backgrounds)
// Varias fotos ao mesmo tempo, com nova tentativa e progresso real.
// ========================================
// O plano do Cloudinary recusa imagem acima de 10 MB ou de 25 megapixels.
// A foto que passa disso e regravada em JPEG na maior qualidade que couber,
// com as mesmas dimensoes. As menores sobem intactas, byte por byte.
const CLOUD_MAX_BYTES = 10 * 1024 * 1024, CLOUD_MAX_PIXELS = 25e6;
let filaAjuste = Promise.resolve();

function caberNoCloudinary(file) {
    if (file.size <= CLOUD_MAX_BYTES) return Promise.resolve(file);
    // Uma por vez: cada foto aberta ocupa mais de 100 MB de memoria
    const vez = filaAjuste.then(() => ajustarFoto(file));
    filaAjuste = vez.catch(() => {});
    return vez;
}

async function ajustarFoto(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { throw new Error('Não consegui abrir esta foto para ajustar o tamanho. Exporte em JPG e tente de novo.'); }
    const canvas = document.createElement('canvas');
    try {
        let escala = Math.min(1, Math.sqrt(CLOUD_MAX_PIXELS / (bmp.width * bmp.height)));
        for (; escala > 0.3; escala *= 0.85) {
            canvas.width = Math.floor(bmp.width * escala);
            canvas.height = Math.floor(bmp.height * escala);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
            for (const q of [1, 0.99, 0.98, 0.96, 0.94, 0.92, 0.9, 0.87, 0.84, 0.8]) {
                const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', q));
                if (!blob) throw new Error('Faltou memória para ajustar esta foto. Feche outras abas e tente de novo.');
                if (blob.size <= CLOUD_MAX_BYTES) return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
            }
        }
        throw new Error('Foto grande demais para o limite de 10 MB');
    } finally {
        bmp.close();
        canvas.width = canvas.height = 0;
    }
}

async function uploadToCloudinary(original, tag, aoAndar = () => {}) {
    const file = await caberNoCloudinary(original);
    // Nome proprio: o preset usa o nome do arquivo, e um segundo IMG_1204.jpg era
    // ignorado e trocado pela foto antiga de mesmo nome que ja estava na conta
    const publicId = `${tag}-${gerarCodigo(16)}`;
    const tentar = () => new Promise((ok, erro) => {
        const dados = new FormData();
        dados.append('file', file);
        dados.append('upload_preset', UPLOAD_PRESET);
        dados.append('tags', tag);
        dados.append('public_id', publicId);
        const x = new XMLHttpRequest();
        x.open('POST', `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`);
        x.timeout = 300000;
        x.upload.onprogress = (e) => { if (e.lengthComputable) aoAndar(e.loaded / e.total); };
        x.onload = () => {
            let r = {};
            try { r = JSON.parse(x.responseText); } catch { /* resposta invalida */ }
            if (r.public_id) return ok(r.public_id);
            erro(Object.assign(new Error(r.error?.message || `Erro ${x.status}`), { definitivo: x.status >= 400 && x.status < 500 && x.status !== 420 && x.status !== 429 }));
        };
        x.onerror = () => erro(new Error('Sem conexão'));
        x.ontimeout = () => erro(new Error('A conexão demorou demais'));
        x.send(dados);
    });
    return (async () => {
        for (let n = 1; ; n++) {
            try { return await tentar(); }
            catch (e) {
                if (e.definitivo || n >= 4) throw e;
                aoAndar(0);
                await espera(1500 * 2 ** (n - 1));
            }
        }
    })();
}

// Envia uma lista. Guarda o que ja subiu para nao repetir se algo falhar.
// Devolve { ids (na ordem), falhas: [{ nome, erro }] }
async function enviarLote(arquivos, tag, memoria, mostrar) {
    const ids = new Array(arquivos.length), falhas = [], partes = new Array(arquivos.length).fill(0);
    let proximo = 0, prontas = 0;
    const desenhar = () => mostrar(prontas, arquivos.length, Math.floor(partes.reduce((s, p) => s + p, 0) / arquivos.length * 100));
    const trabalhar = async () => {
        while (proximo < arquivos.length) {
            const i = proximo++, f = arquivos[i], chave = chaveArquivo(f);
            try {
                ids[i] = memoria.ler(chave) || await uploadToCloudinary(f, tag, p => { partes[i] = p; desenhar(); });
                memoria.gravar(chave, ids[i]);
                prontas++;
            } catch (e) { falhas.push({ nome: f.name, erro: e.message }); }
            partes[i] = 1;
            desenhar();
        }
    };
    desenhar();
    await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
    return { ids: ids.filter(Boolean), falhas };
}

// Lembra, por entrega, quais arquivos ja subiram (sobrevive a fechar o navegador)
function memoriaEnvio(nome) {
    const k = 'jvc-lote-' + nome;
    let m = {};
    try { m = JSON.parse(localStorage.getItem(k)) || {}; } catch { /* vazio */ }
    return {
        ler: (c) => m[c],
        gravar: (c, id) => { m[c] = id; try { localStorage.setItem(k, JSON.stringify(m)); } catch { /* sem espaco: segue so na memoria */ } },
        limpar: () => { try { localStorage.removeItem(k); } catch { /* nada */ } }
    };
}

const loteHTML = (feitas, total, pct) => `<div class="envio-painel"><div class="envio-pct">${pct}<small>%</small></div><div class="envio-meio"><b>Enviando ${feitas} de ${total}</b><div class="barra grande"><i style="width:${pct}%"></i></div><span>Não feche esta aba até terminar.</span></div></div>`;
const falhasHTML = (falhas) => `<div class="aviso alerta"><b>${falhas.length === 1 ? '1 foto falhou' : `${falhas.length} fotos falharam`}.</b> Clique em enviar de novo: só as que faltam serão enviadas.<ul>${falhas.slice(0, 8).map(f => `<li>${esc(f.nome)}: ${esc(f.erro)}</li>`).join('')}${falhas.length > 8 ? `<li>e mais ${falhas.length - 8}</li>` : ''}</ul></div>`;

function ligarDropzone(id, aoReceber) {
    const dz = document.getElementById(id);
    if (!dz) return;
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('dragover'); modalMarcarAlterado(); aoReceber(e.dataTransfer.files); });
}

// Junta novas fotos sem repetir as que ja estao na lista
function juntarFotos(lista, files) {
    const tem = new Set(lista.map(chaveArquivo));
    const novas = Array.from(files).filter(f => {
        const chave = chaveArquivo(f);
        if (!f.type.startsWith('image/') || tem.has(chave)) return false;
        tem.add(chave);
        return true;
    });
    return [...lista, ...novas];
}

function desenharPrevias(id, arquivos, remover, estilo = '') {
    const grade = document.getElementById(id);
    if (!grade) return;
    grade.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src));
    grade.innerHTML = arquivos.map((f, i) => `<div class="preview-item" style="${estilo}"><img src="${URL.createObjectURL(f)}" alt=""><button type="button" class="remove-preview" onclick="${remover}(${i})" aria-label="Remover ${esc(f.name)}"><i class="fas fa-times"></i></button></div>`).join('');
}

// ========================================
// ENTREGAS DE FOTOS
// ========================================
let entregaCapaFile = null;
let entregaFotosFiles = [];
let entregaEditando = null;   // linha do banco quando esta editando
let entregaFotosAtuais = [];  // fotos que ja estao na entrega e continuam nela

async function loadEntregas() {
    try {
        const data = exigir(await supabase.from('entregas').select('*').order('created_at', { ascending: false }));
        const container = document.getElementById('entregasGrid');
        if (!data.length) { container.innerHTML = '<p class="empty">Nenhuma entrega criada</p>'; return; }
        container.innerHTML = data.map(e => {
            const n = (e.fotos || []).length;
            const link = esc(`${window.location.origin}/entrega/?id=${encodeURIComponent(e.codigo)}`);
            return `<div class="galeria-row">
                <div class="galeria-row-info">
                    <strong>${esc(e.cliente_nome)}</strong>
                    <span>${n} foto${n !== 1 ? 's' : ''} · ${formatDate(e.created_at)} · Código: ${esc(e.codigo)}</span>
                </div>
                <div class="galeria-row-actions">
                    <button type="button" class="tbl-btn" onclick="copyToClipboard('${link}')" title="Copiar link" aria-label="Copiar link"><i class="fas fa-link"></i></button>
                    <a href="${link}" target="_blank" rel="noopener" class="tbl-btn" title="Visualizar" aria-label="Visualizar"><i class="fas fa-external-link-alt"></i></a>
                    <button type="button" class="tbl-btn" onclick="editEntrega('${e.id}')" title="Editar" aria-label="Editar"><i class="fas fa-edit"></i></button>
                    <button type="button" class="tbl-btn danger" onclick="deleteEntrega('${e.id}')" aria-label="Excluir"><i class="fas fa-trash"></i></button>
                </div>
            </div>`;
        }).join('');
    } catch (e) { falhaAoCarregar('entregasGrid', e, 'loadEntregas()'); }
}

async function deleteEntrega(id) {
    if (!await confirmar('Excluir esta entrega? O link do cliente para de funcionar.', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('entregas').delete().eq('id', id))) return;
    showToast('Entrega excluída!'); loadEntregas();
}

async function editEntrega(id) {
    try { await openAddEntregaModal(exigir(await supabase.from('entregas').select('*').eq('id', id).single())); }
    catch (e) { showToast(erroAmigavel(e), 'error'); }
}

async function openAddEntregaModal(atual = null) {
    entregaEditando = atual;
    entregaFotosAtuais = [...(atual?.fotos || [])];
    entregaCapaFile = null;
    entregaFotosFiles = [];
    const { data: clientes } = await supabase.from('usuarios').select('id, nome_completo, email').order('nome_completo');
    const opts = (clientes || []).map(c => `<option value="${c.id}"${c.id === atual?.cliente_id ? ' selected' : ''}>${esc(c.nome_completo || c.email)}</option>`).join('')
        // Vinculo com quem nao aparece na lista: mantem, para nao se perder ao salvar
        + (atual?.cliente_id && !(clientes || []).some(c => c.id === atual.cliente_id) ? `<option value="${esc(atual.cliente_id)}" selected>Cliente vinculado atual</option>` : '');
    const capaAtual = atual?.capa_url ? `<div class="preview-item" style="width:200px;aspect-ratio:16/9;margin-top:0.5rem;"><img src="${esc(entregaMini(atual.capa_url, 'w_400,h_225'))}" alt="Capa atual"></div>` : '';

    openModal(atual ? 'Editar Entrega' : 'Nova Entrega de Fotos', `<form class="modal-form" onsubmit="saveEntrega(event)">
        ${atual ? '<p class="aviso"><i class="fas fa-link"></i> O link que você já enviou continua o mesmo e mostra as mudanças assim que você salvar.</p>' : '<p class="aviso alerta"><i class="fas fa-lock-open"></i> A entrega libera o download das fotos em alta. Crie só depois de receber o pagamento.</p>'}
        <div class="form-group">
            <label for="entregaClienteId">Cliente vinculado (para acesso pelo login)</label>
            <select id="entregaClienteId"><option value="">Nenhum (acesso somente por link)</option>${opts}</select>
        </div>
        <div class="form-row">
            <div class="form-group"><label for="entregaCliente">Nome exibido na página</label>
                <input type="text" id="entregaCliente" required placeholder="Nome completo do cliente" value="${esc(atual?.cliente_nome || '')}"></div>
            ${atual ? `<div class="form-group"><label for="entregaCodigo">Código do link</label>
                <input type="text" id="entregaCodigo" readonly value="${esc(atual.codigo)}">
                <small>Não muda, para o link enviado continuar funcionando.</small></div>` : `<div class="form-group"><label for="entregaCodigo">Início do link</label>
                <input type="text" id="entregaCodigo" required placeholder="Ex: ensaio-maria">
                <small>Completo com letras aleatórias, para ninguém adivinhar.</small></div>`}
        </div>
        <div class="form-group"><label for="entregaHistoria">História do ensaio</label>
            <textarea id="entregaHistoria" rows="3" placeholder="Conte um pouco sobre esse ensaio ou evento...">${esc(atual?.historia || '')}</textarea></div>
        <div class="form-group">
            <label>Foto de capa</label>
            <div class="dropzone baixa" id="capaDropzone" onclick="document.getElementById('capaInput').click()"><i class="fas fa-image"></i><p>${atual ? 'Clique ou arraste para trocar a capa' : 'Clique ou arraste a foto de capa'}</p></div>
            <input type="file" id="capaInput" hidden accept="image/*" onchange="handleCapaFile(this.files)">
            <div id="capaPreview">${capaAtual}</div>
        </div>
        <div class="form-group">
            <label>Fotos do álbum <span id="entregaContagem"></span></label>
            ${atual ? '<div id="entregaAtuais"></div>' : ''}
            <div class="dropzone baixa" id="fotosDropzone" onclick="document.getElementById('fotosInput').click()"><i class="fas fa-cloud-upload-alt"></i><p>${atual ? 'Arraste ou clique para adicionar fotos' : 'Arraste as fotos ou clique para selecionar'}</p><small>JPG, PNG, WebP. Fotos acima de 10 MB são ajustadas sozinhas, sem perder resolução.</small></div>
            <input type="file" id="fotosInput" hidden multiple accept="image/*" onchange="handleEntregaFotos(this.files); this.value=''">
            <div class="preview-grid" id="entregaPreviewGrid"></div>
        </div>
        <div id="entregaAndamento"></div>
        <div class="form-actions">
            <button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button>
            <button type="submit" class="btn-submit" id="btnSaveEntrega">${atual ? 'Salvar alterações' : 'Criar entrega'}</button>
        </div>
    </form>`, { largura: 'g' });

    document.getElementById('entregaClienteId').addEventListener('change', (e) => {
        const c = (clientes || []).find(x => x.id === e.target.value);
        if (c) document.getElementById('entregaCliente').value = c.nome_completo || c.email;
    });
    ligarDropzone('capaDropzone', handleCapaFile);
    ligarDropzone('fotosDropzone', handleEntregaFotos);
    if (atual) renderEntregaAtuais();
}

const entregaMini = (id, tamanho) => `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${tamanho},c_fill,q_70/${id}.jpg`;

function renderEntregaAtuais() {
    const n = entregaFotosAtuais.length, tirou = (entregaEditando.fotos || []).length - n;
    document.getElementById('entregaAtuais').innerHTML = `
        <div class="preview-grid">${entregaFotosAtuais.map((f, i) => `<div class="preview-item"><img src="${esc(entregaMini(f, 'w_200,h_200'))}" alt="Foto ${i + 1}" loading="lazy"><button type="button" class="remove-preview" onclick="tirarFotoAtual(${i})" aria-label="Tirar a foto ${i + 1}"><i class="fas fa-times"></i></button></div>`).join('')}</div>
        <p>${tirou ? `<small>${tirou === 1 ? '1 foto sai' : `${tirou} fotos saem`} da entrega quando você salvar.</small> <button type="button" class="btn-cancel" onclick="tirarFotoAtual('desfazer')">Desfazer</button>` : ''}
        ${n ? '<button type="button" class="btn-cancel" onclick="tirarFotoAtual(\'todas\')">Tirar todas</button>' : ''}</p>`;
    renderEntregaContagem();
}

function tirarFotoAtual(qual) {
    if (qual === 'todas') entregaFotosAtuais = [];
    else if (qual === 'desfazer') entregaFotosAtuais = [...entregaEditando.fotos];
    else entregaFotosAtuais.splice(qual, 1);
    modalMarcarAlterado();
    renderEntregaAtuais();
}

function renderEntregaContagem() {
    const n = entregaFotosAtuais.length + entregaFotosFiles.length;
    document.getElementById('entregaContagem').textContent = n ? `(${n})` : '';
}

function handleCapaFile(files) {
    const f = Array.from(files).find(x => x.type.startsWith('image/'));
    if (!f) return;
    entregaCapaFile = f;
    const preview = document.getElementById('capaPreview');
    preview.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src));
    preview.innerHTML = `<div class="preview-item" style="width:200px;aspect-ratio:16/9;margin-top:0.5rem;"><img src="${URL.createObjectURL(f)}" alt=""></div>`;
}

function handleEntregaFotos(files) {
    entregaFotosFiles = juntarFotos(entregaFotosFiles, files);
    renderEntregaPreviews();
}

function renderEntregaPreviews() {
    desenharPrevias('entregaPreviewGrid', entregaFotosFiles, 'removeEntregaFoto');
    renderEntregaContagem();
}

function removeEntregaFoto(i) {
    entregaFotosFiles.splice(i, 1);
    renderEntregaPreviews();
}

async function saveEntrega(e) {
    e.preventDefault();
    const clienteNome = document.getElementById('entregaCliente').value.trim();
    const base = document.getElementById('entregaCodigo').value.trim().toLowerCase().normalize('NFD').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    if (!clienteNome || !base) { showToast('Preencha o nome e o início do link.', 'error'); return; }
    const atual = entregaEditando;
    if (!entregaCapaFile && !atual?.capa_url) { showToast('Selecione uma foto de capa.', 'error'); return; }
    if (!entregaFotosFiles.length && !entregaFotosAtuais.length) { showToast('Selecione as fotos do álbum.', 'error'); return; }

    const btn = document.getElementById('btnSaveEntrega'), tela = document.getElementById('entregaAndamento');
    const memoria = memoriaEnvio('entrega-v3-' + base);
    btn.disabled = true;
    modal.travado = 'As fotos ainda estão sendo enviadas. Interromper? O que já subiu fica guardado para você continuar depois.';
    try {
        const arquivos = entregaCapaFile ? [entregaCapaFile, ...entregaFotosFiles] : entregaFotosFiles;
        const { ids, falhas } = !arquivos.length ? { ids: [], falhas: [] } : await enviarLote(arquivos, 'entrega_' + base, memoria, (f, t, p) => { if (tela.isConnected) tela.innerHTML = loteHTML(f, t, p); });
        if (!tela.isConnected) return;
        if (falhas.length) { tela.innerHTML = falhasHTML(falhas); btn.textContent = 'Enviar as que faltam'; return; }

        const dados = {
            cliente_nome: clienteNome,
            cliente_id: document.getElementById('entregaClienteId').value || null,
            historia: document.getElementById('entregaHistoria').value.trim(),
            capa_url: entregaCapaFile ? ids[0] : atual.capa_url,
            fotos: [...entregaFotosAtuais, ...(entregaCapaFile ? ids.slice(1) : ids)]
        };
        if (atual) {
            if (!exigir(await supabase.from('entregas').update(dados).eq('id', atual.id).select('id')).length) throw new Error('Esta entrega não existe mais.');
            memoria.limpar();
            closeModal(true);
            loadEntregas();
            showToast('Entrega atualizada!');
            return;
        }
        const codigo = `${base}-${gerarCodigo(8)}`;
        exigir(await supabase.from('entregas').insert([{ ...dados, codigo }]));
        memoria.limpar();
        closeModal(true);
        loadEntregas();
        copyToClipboard(`${window.location.origin}/entrega/?id=${codigo}`, `Entrega criada com ${ids.length - 1} fotos. Link copiado!`);
    } catch (err) {
        // O vinculo so aceita quem tem conta; clientes vindos da selecao nao tem
        showToast(err.code === '23503' ? 'Este cliente ainda não tem login no site. Em "Cliente vinculado", escolha "Nenhum" e salve de novo: as fotos já enviadas foram guardadas.' : erroAmigavel(err), 'error');
    } finally {
        modal.travado = '';
        btn.disabled = false;
    }
}

// ========================================
// BACKGROUNDS (Wallpapers)
// ========================================
async function loadBackgrounds() {
    try {
        const { data, error } = await supabase.from('backgrounds').select('*').order('created_at', { ascending: false });
        if (error) throw error;

        // Analytics
        const totalDownloads = (data || []).reduce((sum, bg) => sum + (bg.downloads || 0), 0);
        const totalAtivos = (data || []).filter(bg => bg.ativo).length;
        document.getElementById('bgTotalDownloads').textContent = totalDownloads;
        document.getElementById('bgTotalAtivos').textContent = totalAtivos;

        // Total cadastros
        const { count: cadastrosCount } = await supabase.from('cadastros_leads').select('*', { count: 'exact', head: true }).neq('background_titulo', 'Gerador de Carrossel');
        document.getElementById('bgTotalCadastros').textContent = cadastrosCount || 0;

        // Ranking top 5
        const ranked = [...(data || [])].filter(bg => bg.downloads > 0).sort((a, b) => b.downloads - a.downloads).slice(0, 5);
        const rankingEl = document.getElementById('bgRanking');
        const rankingList = document.getElementById('bgRankingList');
        if (ranked.length > 0) {
            rankingEl.style.display = 'block';
            const maxDl = ranked[0].downloads;
            rankingList.innerHTML = ranked.map((bg, i) => {
                const pct = maxDl > 0 ? (bg.downloads / maxDl) * 100 : 0;
                return `<div style="display:flex;align-items:center;gap:1rem;margin-bottom:0.75rem;">
                    <span style="font-size:0.75rem;color:var(--ambar);font-weight:700;min-width:20px;">#${i+1}</span>
                    <div style="flex:1;">
                        <div style="display:flex;justify-content:space-between;margin-bottom:0.3rem;">
                            <span style="font-size:0.82rem;color:var(--preto);">${esc(bg.titulo || 'Sem titulo')}</span>
                            <span style="font-size:0.78rem;color:var(--ambar);font-weight:600;">${bg.downloads} downloads</span>
                        </div>
                        <div style="width:100%;height:4px;background:var(--linha);border-radius:2px;overflow:hidden;">
                            <div style="height:100%;width:${pct}%;background:var(--amarelo);border-radius:2px;"></div>
                        </div>
                    </div>
                </div>`;
            }).join('');
        } else {
            rankingEl.style.display = 'none';
        }

        // Agrupar por pasta
        const container = document.getElementById('backgroundsGrid');
        if (!data || data.length === 0) { container.innerHTML = '<p class="empty">Nenhum background cadastrado</p>'; return; }

        const pastas = {};
        data.forEach(bg => {
            const pasta = bg.pasta || 'Geral';
            if (!pastas[pasta]) pastas[pasta] = [];
            pastas[pasta].push(bg);
        });

        container.innerHTML = Object.entries(pastas).map(([pasta, bgs]) => {
            const items = bgs.map(bg => {
                const thumb = `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/w_200,h_350,c_fill,q_70/${bg.imagem_url}.jpg`;
                return `<div class="galeria-row" style="align-items:center;">
                    <div style="display:flex;align-items:center;gap:1rem;">
                        <img src="${thumb}" style="width:45px;height:80px;object-fit:cover;border-radius:6px;border:1px solid var(--linha);">
                        <div class="galeria-row-info">
                            <strong>${esc(bg.titulo || 'Sem titulo')}</strong>
                            <span>${bg.downloads || 0} downloads · ${bg.ativo ? 'Ativo' : 'Inativo'} · ${formatDate(bg.created_at)}</span>
                        </div>
                    </div>
                    <div class="galeria-row-actions">
                        <button class="tbl-btn" onclick="openBgInsights('${bg.id}')" title="Insights"><i class="fas fa-chart-pie"></i></button>
                        <button class="tbl-btn ${bg.ativo ? '' : 'danger'}" onclick="toggleBackground('${bg.id}', ${bg.ativo})" title="${bg.ativo ? 'Desativar' : 'Ativar'}">
                            <i class="fas fa-${bg.ativo ? 'eye' : 'eye-slash'}"></i>
                        </button>
                        <button class="tbl-btn danger" onclick="deleteBackground('${bg.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
                    </div>
                </div>`;
            }).join('');
            return `<div style="margin-bottom:2rem;">
                <p style="font-size:0.72rem;letter-spacing:0.15em;text-transform:uppercase;color:var(--ambar);margin-bottom:0.75rem;font-weight:500;display:flex;align-items:center;gap:0.5rem;"><i class="fas fa-folder" style="font-size:0.65rem;"></i> ${esc(pasta)} <span style="color:var(--texto-2);font-weight:400;">(${bgs.length})</span></p>
                ${items}
            </div>`;
        }).join('');
    } catch (e) { falhaAoCarregar('backgroundsGrid', e, 'loadBackgrounds()'); }
}

async function openBgInsights(bgId) {
    // Buscar downloads desse background
    const { data: leads } = await supabase.from('cadastros_leads').select('*').eq('background_id', bgId).order('created_at', { ascending: false });
    const { data: bg } = await supabase.from('backgrounds').select('titulo, downloads, created_at').eq('id', bgId).single();

    const totalDl = bg ? bg.downloads || 0 : 0;
    const diasAtivo = bg ? Math.max(1, Math.floor((Date.now() - new Date(bg.created_at).getTime()) / 86400000)) : 1;
    const mediadia = (totalDl / diasAtivo).toFixed(1);

    let leadsHTML = '<p style="color:var(--texto-2);font-size:0.82rem;text-align:center;padding:1rem;">Nenhum download registrado ainda.</p>';
    if (leads && leads.length > 0) {
        leadsHTML = `<div style="max-height:250px;overflow-y:auto;">` + leads.map(l => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:0.6rem 0;border-bottom:1px solid var(--linha);">
                <div>
                    <span style="font-size:0.85rem;color:var(--preto);">${esc(l.nome)}</span>
                    <span style="font-size:0.75rem;color:var(--texto-2);display:block;">${esc(l.email)} · ${esc(l.telefone)}</span>
                </div>
                <span style="font-size:0.72rem;color:var(--texto-2);">${formatDate(l.created_at)}</span>
            </div>
        `).join('') + `</div>`;
    }

    openModal(`Insights: ${bg?.titulo || 'Sem título'}`, `
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:1rem;margin-bottom:2rem;">
            <div style="text-align:center;padding:1rem;background:var(--fundo);border-radius:8px;">
                <span style="font-size:1.5rem;font-weight:700;color:var(--ambar);display:block;">${totalDl}</span>
                <span style="font-size:0.68rem;color:var(--texto-2);text-transform:uppercase;letter-spacing:1px;">Downloads</span>
            </div>
            <div style="text-align:center;padding:1rem;background:var(--fundo);border-radius:8px;">
                <span style="font-size:1.5rem;font-weight:700;color:var(--green);display:block;">${leads ? leads.length : 0}</span>
                <span style="font-size:0.68rem;color:var(--texto-2);text-transform:uppercase;letter-spacing:1px;">Cadastros</span>
            </div>
            <div style="text-align:center;padding:1rem;background:var(--fundo);border-radius:8px;">
                <span style="font-size:1.5rem;font-weight:700;color:var(--blue);display:block;">${mediadia}</span>
                <span style="font-size:0.68rem;color:var(--texto-2);text-transform:uppercase;letter-spacing:1px;">Downloads/dia</span>
            </div>
        </div>
        <p style="font-size:0.72rem;letter-spacing:0.15em;text-transform:uppercase;color:var(--texto-2);margin-bottom:0.75rem;font-weight:500;">Quem baixou</p>
        ${leadsHTML}
    `);
}

let bgSelectedFile = null;

function openAddBackgroundModal() {
    bgSelectedFile = null;
    openModal('Novo Background', `<form class="modal-form" onsubmit="saveBackground(event)">
        <div class="form-group"><label>Titulo (opcional)</label><input type="text" id="bgTitulo" placeholder="Ex: Paisagem Noturna"></div>
        <div class="form-group"><label>Pasta / Categoria</label><input type="text" id="bgPasta" placeholder="Ex: Natureza, Cidade, Abstrato..." value="Geral"><small style="color:var(--texto-2);font-size:0.72rem;margin-top:0.3rem;display:block;">Organize por tema. Se a pasta nao existir, sera criada automaticamente.</small></div>
        <div class="form-group">
            <label>Imagem do Wallpaper</label>
            <div class="dropzone" id="bgDropzone" onclick="document.getElementById('bgFileInput').click()">
                <i class="fas fa-mobile-alt"></i>
                <p>Arraste a imagem ou clique para selecionar</p>
                <small>Recomendado: 1080x1920px (proporcao celular)</small>
            </div>
            <input type="file" id="bgFileInput" style="display:none" accept="image/*" onchange="previewBgFile(this.files)">
            <div id="bgPreview" style="margin-top:0.75rem;"></div>
        </div>
        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit" id="btnSaveBg">Enviar</button></div>
    </form>`);

    ligarDropzone('bgDropzone', previewBgFile);
}

function previewBgFile(files) {
    if (!files || files.length === 0) return;
    bgSelectedFile = files[0];
    const url = URL.createObjectURL(bgSelectedFile);
    document.getElementById('bgPreview').innerHTML = `<div class="preview-item" style="width:90px;aspect-ratio:9/16;"><img src="${url}"></div>`;
}

async function saveBackground(e) {
    e.preventDefault();
    if (!bgSelectedFile) { showToast('Selecione uma imagem', 'error'); return; }

    const titulo = document.getElementById('bgTitulo').value.trim();
    const pasta = document.getElementById('bgPasta').value.trim() || 'Geral';
    const btn = document.getElementById('btnSaveBg');
    btn.textContent = 'Enviando...';
    btn.disabled = true;

    try {
        const publicId = await uploadToCloudinary(bgSelectedFile, 'backgrounds', p => { btn.textContent = `Enviando ${Math.round(p * 100)}%`; });

        const { error } = await supabase.from('backgrounds').insert([{
            titulo: titulo || null,
            imagem_url: publicId,
            pasta: pasta,
            ativo: true
        }]);
        if (error) throw error;

        showToast('Background adicionado!');
        bgSelectedFile = null;
        closeModal(true);
        loadBackgrounds();
    } catch (err) {
        showToast(erroAmigavel(err), 'error');
        btn.textContent = 'Enviar';
        btn.disabled = false;
    }
}

async function toggleBackground(id, currentState) {
    if (await falhou(supabase.from('backgrounds').update({ ativo: !currentState }).eq('id', id))) return;
    showToast(currentState ? 'Background desativado' : 'Background ativado');
    loadBackgrounds();
}

async function deleteBackground(id) {
    if (!await confirmar('Excluir este background?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('backgrounds').delete().eq('id', id))) return;
    showToast('Background excluido!');
    loadBackgrounds();
}

// ========================================
// CADASTROS / LEADS
// ========================================
async function loadCadastros() {
    try {
        const { data, error } = await supabase.from('cadastros_leads').select('*').order('created_at', { ascending: false });
        if (error) throw error;
        const tbody = document.getElementById('cadastrosTableBody');
        const countEl = document.getElementById('totalLeadsCount');

        if (!data || data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty">Nenhum cadastro recebido</td></tr>';
            if (countEl) countEl.innerHTML = '<i class="fas fa-users"></i> 0 leads';
            return;
        }

        if (countEl) countEl.innerHTML = `<i class="fas fa-users"></i> ${data.length} lead${data.length !== 1 ? 's' : ''}`;

        tbody.innerHTML = data.map(l => `<tr>
            <td>${esc(l.nome || '-')}</td>
            <td>${esc(l.email || '-')}</td>
            <td>${esc(l.telefone || '-')}</td>
            <td>${esc(l.background_titulo || '-')}</td>
            <td>${formatDate(l.created_at)}</td>
            <td>
                <button class="tbl-btn danger" onclick="deleteLead('${l.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
            </td>
        </tr>`).join('');
    } catch (e) { falhaAoCarregar('cadastrosTableBody', e, 'loadCadastros()'); }
}

async function deleteLead(id) {
    if (!await confirmar('Excluir este cadastro?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('cadastros_leads').delete().eq('id', id))) return;
    showToast('Cadastro excluido!');
    loadCadastros();
}


// ========================================
// BACKGROUNDS - UPLOAD EM MASSA
// ========================================
let bulkBgFiles = [];

function openBulkBackgroundModal() {
    bulkBgFiles = [];
    openModal('Upload em Massa', `<form class="modal-form" onsubmit="saveBulkBackgrounds(event)">
        <p style="font-size:0.85rem;color:var(--texto-2);margin-bottom:1.5rem;">Selecione varias imagens de uma vez. Cada uma sera cadastrada como um background individual.</p>
        <div class="form-group">
            <label>Prefixo do titulo (opcional)</label>
            <input type="text" id="bulkBgPrefixo" placeholder="Ex: Paisagem, Abstrato...">
            <small style="color:var(--texto-2);font-size:0.72rem;margin-top:0.3rem;display:block;">Se preenchido, os titulos serao: "Paisagem 1", "Paisagem 2", etc.</small>
        </div>
        <div class="form-group">
            <label>Pasta / Categoria</label>
            <input type="text" id="bulkBgPasta" placeholder="Ex: Natureza, Cidade..." value="Geral">
        </div>
        <div class="form-group">
            <label>Imagens</label>
            <div class="dropzone" id="bulkBgDropzone" onclick="document.getElementById('bulkBgInput').click()">
                <i class="fas fa-images"></i>
                <p>Arraste ou clique para selecionar varias imagens</p>
                <small>JPG, PNG, WebP. Selecione quantas quiser.</small>
            </div>
            <input type="file" id="bulkBgInput" style="display:none" multiple accept="image/*" onchange="handleBulkBgFiles(this.files)">
            <div id="bulkBgInfo" style="margin-top:0.75rem;font-size:0.85rem;color:var(--ambar);display:none;"></div>
            <div class="preview-grid" id="bulkBgPreview"></div>
        </div>
        <div id="bulkBgAndamento"></div>
        <div class="form-actions">
            <button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button>
            <button type="submit" class="btn-submit" id="btnBulkBg">Enviar Todos</button>
        </div>
    </form>`);

    ligarDropzone('bulkBgDropzone', handleBulkBgFiles);
}

function handleBulkBgFiles(files) {
    bulkBgFiles = juntarFotos(bulkBgFiles, files);
    renderBulkBg();
}

function removeBulkBg(i) {
    bulkBgFiles.splice(i, 1);
    renderBulkBg();
}

function renderBulkBg() {
    const info = document.getElementById('bulkBgInfo');
    info.style.display = bulkBgFiles.length ? 'block' : 'none';
    info.textContent = `${bulkBgFiles.length} imagem(ns) selecionada(s)`;
    desenharPrevias('bulkBgPreview', bulkBgFiles, 'removeBulkBg', 'aspect-ratio:9/16;');
}

async function saveBulkBackgrounds(e) {
    e.preventDefault();
    if (!bulkBgFiles.length) { showToast('Selecione pelo menos uma imagem.', 'error'); return; }
    const prefixo = document.getElementById('bulkBgPrefixo').value.trim();
    const pasta = document.getElementById('bulkBgPasta').value.trim() || 'Geral';
    const btn = document.getElementById('btnBulkBg'), tela = document.getElementById('bulkBgAndamento');
    const memoria = memoriaEnvio('backgrounds-v3');
    btn.disabled = true;
    modal.travado = 'As imagens ainda estão sendo enviadas. Interromper?';
    try {
        const { ids, falhas } = await enviarLote(bulkBgFiles, 'backgrounds', memoria, (f, t, p) => { if (tela.isConnected) tela.innerHTML = loteHTML(f, t, p); });
        if (!tela.isConnected) return;
        if (falhas.length) { tela.innerHTML = falhasHTML(falhas); btn.textContent = 'Enviar as que faltam'; return; }
        exigir(await supabase.from('backgrounds').insert(ids.map((id, i) => ({ titulo: prefixo ? `${prefixo} ${i + 1}` : null, imagem_url: id, pasta, ativo: true }))));
        memoria.limpar();
        showToast(`${ids.length} background(s) adicionado(s)!`);
        bulkBgFiles = [];
        closeModal(true);
        loadBackgrounds();
    } catch (err) { showToast(erroAmigavel(err), 'error'); }
    finally { modal.travado = ''; btn.disabled = false; }
}


// ========================================
// BRIEFINGS - QUESTIONARIOS
// ========================================
let briefingPerguntas = [];

async function loadBriefings() {
    try {
        const { data, error } = await supabase.from('briefings').select('*').order('created_at', { ascending: false });
        if (error) throw error;
        const container = document.getElementById('briefingsGrid');
        if (!data || data.length === 0) { container.innerHTML = '<p class="empty">Nenhum briefing criado</p>'; return; }

        container.innerHTML = data.map(b => {
            const numPerguntas = b.perguntas ? b.perguntas.length : 0;
            const link = `${window.location.origin}/briefing/?id=${b.codigo}`;
            return `<div class="galeria-row">
                <div class="galeria-row-info">
                    <strong>${esc(b.titulo)}</strong>
                    <span>${b.cliente_nome ? 'Cliente: ' + esc(b.cliente_nome) + ' · ' : ''}${numPerguntas} pergunta${numPerguntas!==1?'s':''} · ${b.ativo ? 'Ativo' : 'Inativo'} · ${formatDate(b.created_at)}</span>
                </div>
                <div class="galeria-row-actions">
                    <button class="tbl-btn" onclick="copyToClipboard('${link}')" title="Copiar link"><i class="fas fa-link"></i></button>
                    <button class="tbl-btn" onclick="viewBriefingRespostas('${b.id}')" title="Ver respostas"><i class="fas fa-eye"></i></button>
                    <button class="tbl-btn danger" onclick="deleteBriefing('${b.id}')" aria-label="Excluir" title="Excluir"><i class="fas fa-trash"></i></button>
                </div>
            </div>`;
        }).join('');
    } catch (e) { falhaAoCarregar('briefingsGrid', e, 'loadBriefings()'); }
}

function openCreateBriefingModal() {
    briefingPerguntas = [];
    openModal('Criar Briefing', `<form class="modal-form" onsubmit="saveBriefing(event)">
        <div class="form-group"><label>Titulo do Briefing</label><input type="text" id="briefTitulo" required placeholder="Ex: Briefing Ensaio Fotografico"></div>
        <div class="form-group"><label>Nome do Cliente (opcional)</label><input type="text" id="briefCliente" placeholder="Ex: Maria Silva"></div>
        <div class="form-group"><label>Descricao (opcional)</label><textarea id="briefDescricao" rows="2" placeholder="Instrucoes para o cliente..."></textarea></div>

        <div style="margin:2rem 0 1rem;border-top:1px solid var(--linha);padding-top:1.5rem;">
            <p style="font-size:0.72rem;letter-spacing:0.15em;text-transform:uppercase;color:var(--ambar);margin-bottom:1rem;font-weight:500;">Perguntas</p>
            <div id="perguntasContainer"></div>
            <button type="button" onclick="addPergunta()" style="width:100%;padding:0.75rem;background:transparent;border:1px dashed var(--border);color:var(--ambar);font-family:var(--font-body);font-size:0.82rem;cursor:pointer;margin-top:0.75rem;transition:all 0.3s;">
                <i class="fas fa-plus"></i> Adicionar Pergunta
            </button>
        </div>

        <div class="form-actions"><button type="button" class="btn-cancel" onclick="closeModal()">Cancelar</button><button type="submit" class="btn-submit" id="btnSaveBrief">Criar Briefing</button></div>
    </form>`);
    // Adicionar 1 pergunta inicial
    addPergunta();
}

function addPergunta() {
    const idx = briefingPerguntas.length;
    briefingPerguntas.push({ texto: '', tipo: 'curta', opcoes: [] });
    renderPerguntas();
}

function removePergunta(idx) {
    briefingPerguntas.splice(idx, 1);
    renderPerguntas();
}

function renderPerguntas() {
    const container = document.getElementById('perguntasContainer');
    if (!container) return;
    container.innerHTML = briefingPerguntas.map((p, idx) => `
        <div style="background:var(--fundo);border:1px solid var(--linha);border-radius:8px;padding:1rem;margin-bottom:0.75rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;">
                <span style="font-size:0.72rem;color:var(--texto-2);font-weight:500;">Pergunta ${idx+1}</span>
                <button type="button" onclick="removePergunta(${idx})" style="background:none;border:none;color:var(--red);cursor:pointer;font-size:0.85rem;"><i class="fas fa-trash"></i></button>
            </div>
            <input type="text" value="${esc(p.texto)}" onchange="briefingPerguntas[${idx}].texto=this.value" placeholder="Digite a pergunta..." style="width:100%;background:transparent;border:none;border-bottom:1px solid var(--linha);padding:0.5rem 0;font-size:0.9rem;color:var(--preto);font-family:var(--font-body);outline:none;margin-bottom:0.75rem;">
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
                <button type="button" onclick="setTipoPergunta(${idx},'curta')" class="${p.tipo==='curta'?'tipo-btn-active':'tipo-btn'}">Resposta Curta</button>
                <button type="button" onclick="setTipoPergunta(${idx},'longa')" class="${p.tipo==='longa'?'tipo-btn-active':'tipo-btn'}">Resposta Longa</button>
                <button type="button" onclick="setTipoPergunta(${idx},'multipla')" class="${p.tipo==='multipla'?'tipo-btn-active':'tipo-btn'}">Multipla Escolha</button>
            </div>
            ${p.tipo === 'multipla' ? `
                <div style="margin-top:0.75rem;">
                    <p style="font-size:0.68rem;color:var(--texto-2);margin-bottom:0.5rem;">Opcoes (uma por linha):</p>
                    <textarea onchange="briefingPerguntas[${idx}].opcoes=this.value.split('\\n').filter(o=>o.trim())" rows="3" placeholder="Opcao 1\nOpcao 2\nOpcao 3" style="width:100%;background:transparent;border:1px solid var(--linha);border-radius:6px;padding:0.5rem;font-size:0.85rem;color:var(--preto);font-family:var(--font-body);outline:none;resize:vertical;">${esc((p.opcoes||[]).join('\n'))}</textarea>
                </div>
            ` : ''}
        </div>
    `).join('');
}

function setTipoPergunta(idx, tipo) {
    briefingPerguntas[idx].tipo = tipo;
    if (tipo !== 'multipla') briefingPerguntas[idx].opcoes = [];
    renderPerguntas();
}

async function saveBriefing(e) {
    e.preventDefault();
    const titulo = document.getElementById('briefTitulo').value.trim();
    const clienteNome = document.getElementById('briefCliente').value.trim();
    const descricao = document.getElementById('briefDescricao').value.trim();

    if (!titulo) { showToast('Preencha o titulo', 'error'); return; }
    if (!briefingPerguntas.some(p => p.texto.trim())) { showToast('Adicione pelo menos uma pergunta', 'error'); return; }

    // Filtrar perguntas vazias
    const perguntas = briefingPerguntas.filter(p => p.texto.trim());

    const codigo = titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '') + '-' + Date.now().toString(36);

    const btn = document.getElementById('btnSaveBrief');
    btn.textContent = 'Salvando...';
    btn.disabled = true;

    try {
        const { error } = await supabase.from('briefings').insert([{
            titulo,
            descricao: descricao || null,
            cliente_nome: clienteNome || null,
            perguntas,
            codigo,
            ativo: true
        }]);
        if (error) throw error;

        const link = `${window.location.origin}/briefing/?id=${codigo}`;
        showToast('Briefing criado!');
        closeModal(true);

        // Mostrar link
        setTimeout(() => {
            openModal('Briefing Criado!', `
                <div style="text-align:center;padding:1rem;">
                    <i class="fas fa-check-circle" style="font-size:2.5rem;color:var(--green);margin-bottom:1rem;display:block;"></i>
                    <p style="font-size:0.9rem;margin-bottom:1.5rem;">Envie este link para o cliente preencher:</p>
                    <div style="display:flex;gap:0.5rem;align-items:center;">
                        <input type="text" value="${link}" readonly style="flex:1;background:var(--fundo);border:1px solid var(--linha);border-radius:6px;padding:0.7rem;color:var(--ambar);font-size:0.82rem;font-family:monospace;">
                        <button onclick="copyToClipboard('${link}');this.textContent='Copiado!'" style="background:var(--amarelo);color:var(--preto);border:none;padding:0.7rem 1rem;font-size:0.72rem;font-weight:700;cursor:pointer;white-space:nowrap;">Copiar</button>
                    </div>
                </div>
            `);
        }, 300);

        loadBriefings();
    } catch (err) {
        showToast(erroAmigavel(err), 'error');
        btn.textContent = 'Criar Briefing';
        btn.disabled = false;
    }
}

async function viewBriefingRespostas(briefingId) {
    const { data: respostas, error } = await supabase.from('briefing_respostas').select('*').eq('briefing_id', briefingId).order('created_at', { ascending: false });
    const { data: briefing } = await supabase.from('briefings').select('titulo, perguntas').eq('id', briefingId).single();

    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    let html = '';
    if (!respostas || respostas.length === 0) {
        html = '<p style="text-align:center;color:var(--texto-2);padding:2rem;">Nenhuma resposta recebida ainda.</p>';
    } else {
        html = respostas.map((r, idx) => {
            const answers = r.respostas || [];
            const perguntas = briefing ? briefing.perguntas : [];
            const answersHTML = answers.map((a, i) => {
                const pergunta = perguntas[i] ? perguntas[i].texto : `Pergunta ${i+1}`;
                return `<div style="margin-bottom:0.75rem;">
                    <span style="font-size:0.72rem;color:var(--ambar);display:block;margin-bottom:0.2rem;">${esc(pergunta)}</span>
                    <span style="font-size:0.88rem;color:var(--preto);">${esc(a || '(vazio)')}</span>
                </div>`;
            }).join('');
            return `<div style="background:var(--fundo);border:1px solid var(--linha);border-radius:8px;padding:1.25rem;margin-bottom:1rem;">
                <div style="display:flex;justify-content:space-between;margin-bottom:1rem;">
                    <span style="font-size:0.82rem;font-weight:500;">${esc(r.respondido_por || 'Anonimo')}</span>
                    <span style="font-size:0.72rem;color:var(--texto-2);">${formatDate(r.created_at)}</span>
                </div>
                ${answersHTML}
            </div>`;
        }).join('');
    }

    openModal(`Respostas: ${briefing?.titulo || ''} (${respostas ? respostas.length : 0})`, `<div style="max-height:60vh;overflow-y:auto;">${html}</div>`);
}

async function deleteBriefing(id) {
    if (!await confirmar('Excluir este briefing e todas as respostas?', { ok: 'Excluir', perigo: true })) return;
    if (await falhou(supabase.from('briefing_respostas').delete().eq('briefing_id', id))) return;
    if (await falhou(supabase.from('briefings').delete().eq('id', id))) return;
    showToast('Briefing excluido!');
    loadBriefings();
}


// ========================================
// ROLETA - LEADS E CUPONS
// ========================================
async function loadRoletaLeads() {
    try {
        const { data, error } = await supabase
            .from('roleta_leads')
            .select('*')
            .order('criado_em', { ascending: false });

        if (error) throw error;

        const leads = data || [];
        const total = leads.length;
        const cupons = leads.filter(l => l.cupom && l.cupom !== 'SEM-CUPOM').length;
        const passou = total - cupons;

        // Stats
        document.getElementById('roletaStatTotal').textContent = total;
        document.getElementById('roletaStatCupons').textContent = cupons;
        document.getElementById('roletaStatPassou').textContent = passou;
        const badge = document.getElementById('roletaTotalBadge');
        if (badge) badge.innerHTML = `<i class="fas fa-users"></i> ${total} participante${total !== 1 ? 's' : ''}`;

        // Breakdown por desconto
        const breakdown = {};
        leads.forEach(l => {
            const key = l.desconto || 'Passou a vez';
            breakdown[key] = (breakdown[key] || 0) + 1;
        });

        const bdEl = document.getElementById('roletaBreakdown');
        const bdList = document.getElementById('roletaBreakdownList');
        if (Object.keys(breakdown).length > 0) {
            bdEl.style.display = 'block';
            const colors = {
                '20%': 'var(--green)',
                '30%': 'var(--blue)',
                '50%': 'var(--ambar)',
                '100%': 'var(--preto)',
                'Passou a vez': 'var(--texto-2)'
            };
            bdList.innerHTML = Object.entries(breakdown)
                .sort((a, b) => b[1] - a[1])
                .map(([key, count]) => {
                    const color = colors[key] || 'var(--preto)';
                    return `<div style="background:var(--branco);border:1px solid var(--linha);border-radius:8px;padding:0.75rem 1.25rem;display:flex;align-items:center;gap:0.75rem;">
                        <span style="font-size:1rem;font-weight:800;color:${color};">${esc(key)}</span>
                        <span style="font-size:0.72rem;color:var(--texto-2);">${count} pessoa${count !== 1 ? 's' : ''}</span>
                    </div>`;
                }).join('');
        }

        // Tabela
        const tbody = document.getElementById('roletaTableBody');
        if (leads.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="empty">Nenhum participante ainda</td></tr>';
            return;
        }

        const descColors = {
            '20%': 'badge-success',
            '30%': 'badge-info',
            '50%': 'badge-warning',
            '100%': 'badge-purple'
        };

        tbody.innerHTML = leads.map(l => `
            <tr>
                <td>${esc(l.nome)}</td>
                <td>${esc(l.telefone)}</td>
                <td>${esc(l.email)}</td>
                <td>${esc(l.cidade)}</td>
                <td>${l.desconto && l.cupom !== 'SEM-CUPOM'
                    ? `<span class="badge ${descColors[l.desconto] || 'badge-success'}">${esc(l.desconto)}</span>`
                    : '<span style="color:var(--texto-2);font-size:0.78rem;">Passou</span>'
                }</td>
                <td style="font-family:monospace;font-size:0.82rem;color:var(--ambar);">${esc(l.cupom || '-')}</td>
                <td>${formatDate(l.criado_em)}</td>
                <td>
                    <a href="https://wa.me/55${String(l.telefone || '').replace(/\D/g,'')}" target="_blank" class="tbl-btn" title="WhatsApp">
                        <i class="fab fa-whatsapp" style="color:#25D366;"></i>
                    </a>
                    <button class="tbl-btn danger" onclick="deleteRoletaLead('${l.id}')" aria-label="Excluir" title="Excluir">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>
        `).join('');

    } catch (e) {
        falhaAoCarregar('roletaTableBody', e, 'loadRoletaLeads()');
    }
}

async function deleteRoletaLead(id) {
    if (!await confirmar('Remover este participante?', { ok: 'Excluir', perigo: true })) return;
    const { error } = await supabase.from('roleta_leads').delete().eq('id', id);
    if (error) { showToast(erroAmigavel(error), 'error'); return; }
    showToast('Removido!');
    loadRoletaLeads();
}
