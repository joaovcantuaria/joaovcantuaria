-- ========================================
-- GALERIAS DE SELECAO (albuns privados)
-- Execute INTEIRO no SQL Editor do Supabase (pode rodar mais de uma vez)
-- Requer o SEGURANCA_RLS.sql ja aplicado (usa public.is_admin()).
-- ========================================
-- Como a protecao funciona:
--   * A foto original NUNCA e enviada. O painel grava a marca d'agua nos
--     pixels, em baixa resolucao, e envia somente essa copia.
--   * As copias ficam num bucket PRIVADO. Cada leitura passa pelo banco, que
--     so libera se o visitante tiver um acesso valido daquele album.
--   * O visitante nunca consulta as tabelas: so usa as funcoes gal_*.
-- ========================================

-- ----------------------------------------
-- 1. Tabelas
-- ----------------------------------------
CREATE TABLE IF NOT EXISTS gal_albuns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo TEXT NOT NULL UNIQUE,
    titulo TEXT NOT NULL,
    mensagem TEXT,
    senha TEXT,
    fotos_inclusas INTEGER NOT NULL DEFAULT 15 CHECK (fotos_inclusas >= 0),
    valor_extra NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (valor_extra >= 0),
    permite_extras BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'publicado', 'encerrado')),
    expira_em TIMESTAMPTZ,
    marca JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Uma linha por foto, criada ANTES do envio: e o que permite retomar um
-- upload interrompido sabendo o que ja foi e o que falta.
CREATE TABLE IF NOT EXISTS gal_fotos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    album_id UUID NOT NULL REFERENCES gal_albuns(id) ON DELETE CASCADE,
    ordem INTEGER NOT NULL,
    nome_original TEXT NOT NULL,
    chave TEXT NOT NULL,
    tamanho BIGINT NOT NULL DEFAULT 0,
    largura INTEGER,
    altura INTEGER,
    caminho TEXT,
    caminho_mini TEXT,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviada', 'erro')),
    erro TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (album_id, chave)
);
CREATE INDEX IF NOT EXISTS idx_gal_fotos_album ON gal_fotos(album_id, ordem);

-- Cada pessoa que escolhe fotos num album
CREATE TABLE IF NOT EXISTS gal_clientes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    album_id UUID NOT NULL REFERENCES gal_albuns(id) ON DELETE CASCADE,
    nome TEXT NOT NULL,
    telefone TEXT,
    token TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'escolhendo' CHECK (status IN ('escolhendo', 'finalizada')),
    mensagem TEXT,
    total_escolhidas INTEGER,
    valor_extras NUMERIC(10,2),
    finalizada_em TIMESTAMPTZ,
    ultimo_acesso TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gal_clientes_album ON gal_clientes(album_id, created_at DESC);

CREATE TABLE IF NOT EXISTS gal_escolhas (
    cliente_id UUID NOT NULL REFERENCES gal_clientes(id) ON DELETE CASCADE,
    foto_id UUID NOT NULL REFERENCES gal_fotos(id) ON DELETE CASCADE,
    estado TEXT CHECK (estado IN ('sim', 'talvez', 'nao')),
    comentario TEXT,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (cliente_id, foto_id)
);
CREATE INDEX IF NOT EXISTS idx_gal_escolhas_foto ON gal_escolhas(foto_id);

-- Erros de codigo/senha, para bloquear quem tenta adivinhar
CREATE TABLE IF NOT EXISTS gal_tentativas (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ip TEXT NOT NULL,
    quando TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gal_tentativas ON gal_tentativas(ip, quando);

-- Marca d'agua padrao do estudio (linha unica)
CREATE TABLE IF NOT EXISTS gal_marca (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    config JSONB NOT NULL DEFAULT '{}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO gal_marca (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------
-- 2. Tabelas fechadas: somente o admin
-- ----------------------------------------
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['gal_albuns','gal_fotos','gal_clientes','gal_escolhas','gal_tentativas','gal_marca'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS "Admin acesso total" ON public.%I', t);
        EXECUTE format('CREATE POLICY "Admin acesso total" ON public.%I FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    END LOOP;
END $$;

-- ----------------------------------------
-- 3. Funcoes internas
-- ----------------------------------------
CREATE OR REPLACE FUNCTION public.gal_ip()
RETURNS TEXT
LANGUAGE sql STABLE SET search_path = public
AS $$
    SELECT COALESCE(NULLIF(current_setting('request.headers', true), '')::json->>'cf-connecting-ip', 'desconhecido');
$$;

-- 20 erros em 15 minutos bloqueiam aquele IP
CREATE OR REPLACE FUNCTION public.gal_bloqueado()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT count(*) >= 20 FROM gal_tentativas
    WHERE ip = gal_ip() AND quando > NOW() - INTERVAL '15 minutes';
$$;

CREATE OR REPLACE FUNCTION public.gal_errou()
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
    DELETE FROM gal_tentativas WHERE quando < NOW() - INTERVAL '1 day';
    INSERT INTO gal_tentativas (ip) VALUES (gal_ip());
$$;

-- Cliente dono do acesso, somente com o album publicado e dentro do prazo
CREATE OR REPLACE FUNCTION public.gal_cliente(p_token TEXT)
RETURNS gal_clientes
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT c.* FROM gal_clientes c
    JOIN gal_albuns a ON a.id = c.album_id
    WHERE c.token = p_token
      AND length(p_token) = 64
      AND a.status = 'publicado'
      AND (a.expira_em IS NULL OR a.expira_em > NOW());
$$;

-- Usada pela politica do Storage: este visitante pode ler este arquivo?
CREATE OR REPLACE FUNCTION public.gal_pode_ver(p_arquivo TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM gal_cliente(NULLIF(current_setting('request.headers', true), '')::json->>'x-galeria-token') c
        JOIN gal_fotos f ON f.album_id = c.album_id
        WHERE f.status = 'enviada' AND p_arquivo IN (f.caminho, f.caminho_mini)
    );
$$;

-- ----------------------------------------
-- 4. Funcoes usadas pela pagina do cliente
-- ----------------------------------------

-- Tela de entrada: mostra so o titulo e se pede senha
CREATE OR REPLACE FUNCTION public.gal_abrir(p_codigo TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE a gal_albuns;
BEGIN
    IF gal_bloqueado() THEN RETURN jsonb_build_object('erro', 'bloqueado'); END IF;
    SELECT * INTO a FROM gal_albuns WHERE codigo = trim(p_codigo) AND status <> 'rascunho';
    IF a.id IS NULL THEN
        PERFORM gal_errou();
        RETURN jsonb_build_object('erro', 'nao_encontrado');
    END IF;
    IF a.status = 'encerrado' OR a.expira_em <= NOW() THEN
        RETURN jsonb_build_object('erro', 'encerrado', 'titulo', a.titulo);
    END IF;
    RETURN jsonb_build_object('titulo', a.titulo, 'mensagem', a.mensagem, 'pede_senha', COALESCE(a.senha, '') <> '');
END;
$$;

-- Entrada: devolve um acesso pessoal e secreto
CREATE OR REPLACE FUNCTION public.gal_entrar(p_codigo TEXT, p_senha TEXT, p_nome TEXT, p_telefone TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    a gal_albuns;
    v_token TEXT;
BEGIN
    IF gal_bloqueado() THEN RETURN jsonb_build_object('erro', 'bloqueado'); END IF;
    SELECT * INTO a FROM gal_albuns
    WHERE codigo = trim(p_codigo) AND status = 'publicado' AND (expira_em IS NULL OR expira_em > NOW());
    IF a.id IS NULL THEN
        PERFORM gal_errou();
        RETURN jsonb_build_object('erro', 'nao_encontrado');
    END IF;
    IF COALESCE(a.senha, '') <> '' AND a.senha IS DISTINCT FROM trim(COALESCE(p_senha, '')) THEN
        PERFORM gal_errou();
        RETURN jsonb_build_object('erro', 'senha');
    END IF;
    IF length(trim(COALESCE(p_nome, ''))) < 2 THEN RETURN jsonb_build_object('erro', 'nome'); END IF;
    IF length(regexp_replace(COALESCE(p_telefone, ''), '\D', '', 'g')) NOT BETWEEN 10 AND 13 THEN
        RETURN jsonb_build_object('erro', 'telefone');
    END IF;
    -- Trava contra alguem criar milhares de acessos falsos
    IF (SELECT count(*) FROM gal_clientes WHERE album_id = a.id) >= 300 THEN
        RETURN jsonb_build_object('erro', 'lotado');
    END IF;

    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    INSERT INTO gal_clientes (album_id, nome, telefone, token)
    VALUES (a.id, left(trim(p_nome), 120), left(regexp_replace(p_telefone, '\D', '', 'g'), 13), v_token);
    RETURN jsonb_build_object('token', v_token);
END;
$$;

-- Tudo que a pagina precisa. Nunca devolve o nome do arquivo original.
CREATE OR REPLACE FUNCTION public.gal_dados(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    c gal_clientes;
    a gal_albuns;
BEGIN
    SELECT * INTO c FROM gal_cliente(p_token);
    IF c.id IS NULL THEN RETURN jsonb_build_object('erro', 'acesso'); END IF;
    SELECT * INTO a FROM gal_albuns WHERE id = c.album_id;
    UPDATE gal_clientes SET ultimo_acesso = NOW() WHERE id = c.id;

    RETURN jsonb_build_object(
        'album', jsonb_build_object('titulo', a.titulo, 'mensagem', a.mensagem, 'inclusas', a.fotos_inclusas,
            'valor_extra', a.valor_extra, 'permite_extras', a.permite_extras, 'expira_em', a.expira_em),
        'cliente', jsonb_build_object('nome', c.nome, 'status', c.status, 'mensagem', c.mensagem, 'finalizada_em', c.finalizada_em),
        'fotos', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', f.id, 'n', f.numero, 'l', f.largura, 'a', f.altura,
                'g', f.caminho, 'p', f.caminho_mini, 'e', e.estado, 'c', e.comentario) ORDER BY f.numero)
            FROM (SELECT x.*, row_number() OVER (ORDER BY x.ordem, x.id) AS numero
                  FROM gal_fotos x WHERE x.album_id = a.id AND x.status = 'enviada') f
            LEFT JOIN gal_escolhas e ON e.foto_id = f.id AND e.cliente_id = c.id
        ), '[]'::jsonb)
    );
END;
$$;

-- Marca uma foto (sim / talvez / nao / null = limpar) e guarda o comentario
CREATE OR REPLACE FUNCTION public.gal_marcar(p_token TEXT, p_foto UUID, p_estado TEXT, p_comentario TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    c gal_clientes;
    a gal_albuns;
    v_total INTEGER;
    v_coment TEXT := NULLIF(left(trim(COALESCE(p_comentario, '')), 500), '');
BEGIN
    SELECT * INTO c FROM gal_cliente(p_token);
    IF c.id IS NULL THEN RETURN jsonb_build_object('erro', 'acesso'); END IF;
    -- Uma alteracao por vez para o mesmo cliente (dois celulares abertos)
    SELECT * INTO c FROM gal_clientes WHERE id = c.id FOR UPDATE;
    IF c.status = 'finalizada' THEN RETURN jsonb_build_object('erro', 'finalizada'); END IF;
    IF p_estado IS NOT NULL AND p_estado NOT IN ('sim', 'talvez', 'nao') THEN RETURN jsonb_build_object('erro', 'estado'); END IF;
    IF NOT EXISTS (SELECT 1 FROM gal_fotos WHERE id = p_foto AND album_id = c.album_id AND status = 'enviada') THEN
        RETURN jsonb_build_object('erro', 'foto');
    END IF;
    SELECT * INTO a FROM gal_albuns WHERE id = c.album_id;
    SELECT count(*) INTO v_total FROM gal_escolhas WHERE cliente_id = c.id AND estado = 'sim' AND foto_id <> p_foto;
    IF p_estado = 'sim' AND NOT a.permite_extras AND v_total >= a.fotos_inclusas THEN
        RETURN jsonb_build_object('erro', 'limite');
    END IF;

    IF p_estado IS NULL AND v_coment IS NULL THEN
        DELETE FROM gal_escolhas WHERE cliente_id = c.id AND foto_id = p_foto;
    ELSE
        INSERT INTO gal_escolhas (cliente_id, foto_id, estado, comentario) VALUES (c.id, p_foto, p_estado, v_coment)
        ON CONFLICT (cliente_id, foto_id) DO UPDATE SET estado = EXCLUDED.estado, comentario = EXCLUDED.comentario, atualizado_em = NOW();
    END IF;
    UPDATE gal_clientes SET ultimo_acesso = NOW() WHERE id = c.id;
    RETURN jsonb_build_object('ok', true, 'total', v_total + CASE WHEN p_estado = 'sim' THEN 1 ELSE 0 END);
END;
$$;

-- Fecha a selecao. O total e o valor sao calculados aqui, nunca no navegador.
CREATE OR REPLACE FUNCTION public.gal_finalizar(p_token TEXT, p_mensagem TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    c gal_clientes;
    a gal_albuns;
    v_total INTEGER;
    v_extras NUMERIC(10,2);
BEGIN
    SELECT * INTO c FROM gal_cliente(p_token);
    IF c.id IS NULL THEN RETURN jsonb_build_object('erro', 'acesso'); END IF;
    SELECT * INTO c FROM gal_clientes WHERE id = c.id FOR UPDATE;
    IF c.status = 'finalizada' THEN RETURN jsonb_build_object('erro', 'finalizada'); END IF;
    SELECT * INTO a FROM gal_albuns WHERE id = c.album_id;
    SELECT count(*) INTO v_total FROM gal_escolhas WHERE cliente_id = c.id AND estado = 'sim';
    IF v_total = 0 THEN RETURN jsonb_build_object('erro', 'vazia'); END IF;
    IF NOT a.permite_extras AND v_total > a.fotos_inclusas THEN RETURN jsonb_build_object('erro', 'limite'); END IF;
    v_extras := GREATEST(0, v_total - a.fotos_inclusas) * a.valor_extra;

    UPDATE gal_clientes SET status = 'finalizada', mensagem = NULLIF(left(trim(COALESCE(p_mensagem, '')), 1000), ''),
        total_escolhidas = v_total, valor_extras = v_extras, finalizada_em = NOW(), ultimo_acesso = NOW()
    WHERE id = c.id;
    RETURN jsonb_build_object('ok', true, 'total', v_total, 'valor_extras', v_extras);
END;
$$;

-- Resumo dos albuns para o painel. Sem SECURITY DEFINER: respeita as
-- politicas, entao quem nao e admin recebe zero linhas.
CREATE OR REPLACE FUNCTION public.gal_resumo()
RETURNS TABLE (album_id UUID, total BIGINT, enviadas BIGINT, clientes BIGINT, finalizadas BIGINT, capa TEXT)
LANGUAGE sql STABLE SET search_path = public
AS $$
    SELECT a.id,
        (SELECT count(*) FROM gal_fotos f WHERE f.album_id = a.id),
        (SELECT count(*) FROM gal_fotos f WHERE f.album_id = a.id AND f.status = 'enviada'),
        (SELECT count(*) FROM gal_clientes c WHERE c.album_id = a.id),
        (SELECT count(*) FROM gal_clientes c WHERE c.album_id = a.id AND c.status = 'finalizada'),
        (SELECT f.caminho_mini FROM gal_fotos f WHERE f.album_id = a.id AND f.status = 'enviada' ORDER BY f.ordem LIMIT 1)
    FROM gal_albuns a;
$$;

-- ----------------------------------------
-- 5. Permissoes das funcoes
-- ----------------------------------------
REVOKE ALL ON FUNCTION public.gal_ip() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_bloqueado() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_errou() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_cliente(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_pode_ver(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gal_abrir(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gal_entrar(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gal_dados(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gal_marcar(TEXT, UUID, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gal_finalizar(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gal_resumo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gal_resumo() TO authenticated;
GRANT EXECUTE ON FUNCTION public.gal_pode_ver(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gal_abrir(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gal_entrar(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gal_dados(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gal_marcar(TEXT, UUID, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gal_finalizar(TEXT, TEXT) TO anon, authenticated;

-- ----------------------------------------
-- 6. Arquivos: bucket PRIVADO, so imagens, ate 3 MB cada
-- ----------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('provas', 'provas', false, 3145728, ARRAY['image/webp', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 3145728, allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

DROP POLICY IF EXISTS "provas: admin acesso total" ON storage.objects;
CREATE POLICY "provas: admin acesso total" ON storage.objects
    FOR ALL TO authenticated
    USING (bucket_id = 'provas' AND public.is_admin())
    WITH CHECK (bucket_id = 'provas' AND public.is_admin());

DROP POLICY IF EXISTS "provas: cliente ve o proprio album" ON storage.objects;
CREATE POLICY "provas: cliente ve o proprio album" ON storage.objects
    FOR SELECT TO anon, authenticated
    USING (bucket_id = 'provas' AND public.gal_pode_ver(name));

-- Conferencia: 6 tabelas com true e o bucket com public = false
SELECT tablename AS item, rowsecurity AS protegido FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'gal\_%'
UNION ALL
SELECT 'bucket provas (privado)', NOT public FROM storage.buckets WHERE id = 'provas'
ORDER BY 1;
