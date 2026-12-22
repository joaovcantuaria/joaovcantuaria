-- ========================================
-- SELECAO: A MESMA PESSOA NAO VIRA OUTRA A CADA LOGIN
-- Execute INTEIRO no SQL Editor do Supabase (pode rodar mais de uma vez)
-- Requer GALERIAS_SELECAO.sql e CLIENTES_SELECAO.sql ja aplicados.
-- ========================================

-- Quantas vezes a pessoa voltou ao album
ALTER TABLE gal_clientes ADD COLUMN IF NOT EXISTS acessos INTEGER NOT NULL DEFAULT 1;

-- Nome completo comparavel: sem acento, minusculo, espacos unicos
CREATE OR REPLACE FUNCTION public.gal_nome_chave(p TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
    SELECT regexp_replace(translate(lower(trim(COALESCE(p, ''))), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'), '\s+', ' ', 'g');
$$;

-- Mesma pessoa no mesmo album: nome completo igual, ou mesmo telefone com o
-- mesmo primeiro nome (familiares que dividem o numero continuam separados)
CREATE OR REPLACE FUNCTION public.gal_mesma_pessoa(n1 TEXT, f1 TEXT, n2 TEXT, f2 TEXT)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
    SELECT gal_nome_chave(n1) = gal_nome_chave(n2)
        OR (gal_so_fone(f1) <> '' AND gal_so_fone(f1) = gal_so_fone(f2) AND gal_primeiro_nome(n1) = gal_primeiro_nome(n2));
$$;

-- Conta uma visita nova quando a pessoa volta depois de 30 minutos
CREATE OR REPLACE FUNCTION public.gal_conta_acesso()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
    IF NEW.acessos = OLD.acessos AND NEW.ultimo_acesso > OLD.ultimo_acesso + INTERVAL '30 minutes' THEN
        NEW.acessos := OLD.acessos + 1;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_gal_conta_acesso ON gal_clientes;
CREATE TRIGGER trg_gal_conta_acesso BEFORE UPDATE OF ultimo_acesso ON gal_clientes
    FOR EACH ROW EXECUTE FUNCTION public.gal_conta_acesso();

-- Login: reconhece quem ja entrou e devolve o mesmo acesso
CREATE OR REPLACE FUNCTION public.gal_entrar(p_codigo TEXT, p_senha TEXT, p_nome TEXT, p_telefone TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    a gal_albuns;
    v_token TEXT;
    v_id UUID;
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

    -- Dois logins ao mesmo tempo da mesma pessoa nao criam duas
    PERFORM pg_advisory_xact_lock(hashtext('gal_entrar' || a.id::text || gal_primeiro_nome(p_nome)));
    SELECT id, token INTO v_id, v_token FROM gal_clientes
    WHERE album_id = a.id AND gal_mesma_pessoa(nome, telefone, p_nome, p_telefone)
    ORDER BY (status = 'finalizada') DESC, ultimo_acesso DESC
    LIMIT 1;
    IF v_id IS NOT NULL THEN
        UPDATE gal_clientes SET ultimo_acesso = NOW() WHERE id = v_id;
        RETURN jsonb_build_object('token', v_token);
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
REVOKE ALL ON FUNCTION public.gal_entrar(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gal_entrar(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_nome_chave(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_mesma_pessoa(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_conta_acesso() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------
-- Junta as pessoas que ja foram repetidas. Fica com a seleção mais avançada
-- e traz as escolhas das outras (vale a mais recente de cada foto).
-- Nunca mexe numa seleção já enviada: se a repetida tiver escolhas, as duas ficam.
-- ----------------------------------------
CREATE TEMP TABLE IF NOT EXISTS gal_juntadas (juntadas INT, mantidas INT, clientes_removidos INT);
TRUNCATE gal_juntadas;
DO $$
DECLARE
    c gal_clientes;
    d gal_clientes;
    v_juntadas INT := 0;
    v_mantidas INT := 0;
    v_removidos INT := 0;
    v_usuarios UUID[] := '{}';
    v_u UUID;
    v_preso BOOLEAN;
    fk RECORD;
BEGIN
    FOR c IN SELECT * FROM gal_clientes ORDER BY album_id, (status = 'finalizada') DESC, ultimo_acesso DESC LOOP
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM gal_clientes WHERE id = c.id);
        FOR d IN SELECT * FROM gal_clientes x
                 WHERE x.album_id = c.album_id AND x.id <> c.id AND gal_mesma_pessoa(x.nome, x.telefone, c.nome, c.telefone) LOOP
            IF d.status = 'finalizada' OR (c.status = 'finalizada' AND EXISTS (SELECT 1 FROM gal_escolhas WHERE cliente_id = d.id)) THEN
                -- Cada par conta uma vez so
                IF d.status <> 'finalizada' OR (c.status = 'finalizada' AND d.id > c.id) THEN v_mantidas := v_mantidas + 1; END IF;
                CONTINUE;
            END IF;
            IF c.status <> 'finalizada' THEN
                INSERT INTO gal_escolhas (cliente_id, foto_id, estado, comentario, atualizado_em)
                SELECT c.id, foto_id, estado, comentario, atualizado_em FROM gal_escolhas WHERE cliente_id = d.id
                ON CONFLICT (cliente_id, foto_id) DO UPDATE
                    SET estado = EXCLUDED.estado, comentario = EXCLUDED.comentario, atualizado_em = EXCLUDED.atualizado_em
                    WHERE gal_escolhas.atualizado_em < EXCLUDED.atualizado_em;
            END IF;
            UPDATE gal_clientes SET
                acessos = acessos + d.acessos,
                ultimo_acesso = GREATEST(ultimo_acesso, d.ultimo_acesso),
                created_at = LEAST(created_at, d.created_at),
                usuario_id = COALESCE(usuario_id, d.usuario_id),
                -- Fica a escrita mais caprichada do nome (com maiusculas e acentos)
                nome = CASE WHEN nome = lower(nome) AND d.nome <> lower(d.nome) THEN d.nome ELSE nome END
            WHERE id = c.id;
            IF d.usuario_id IS NOT NULL THEN v_usuarios := v_usuarios || d.usuario_id; END IF;
            DELETE FROM gal_clientes WHERE id = d.id;
            v_juntadas := v_juntadas + 1;
        END LOOP;
    END LOOP;

    -- Cadastros em Clientes criados so por essas entradas repetidas. Fica
    -- qualquer um que tenha e-mail, outra seleção, projeto ou outro vinculo.
    FOREACH v_u IN ARRAY v_usuarios LOOP
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM usuarios WHERE id = v_u AND email IS NULL AND origem LIKE 'Seleção de fotos:%');
        CONTINUE WHEN EXISTS (SELECT 1 FROM gal_clientes WHERE usuario_id = v_u);
        v_preso := false;
        FOR fk IN SELECT con.conrelid::regclass AS tabela, att.attname AS coluna
                  FROM pg_constraint con JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
                  WHERE con.contype = 'f' AND con.confrelid = 'public.usuarios'::regclass AND con.conrelid <> 'public.gal_clientes'::regclass LOOP
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', fk.tabela, fk.coluna) INTO v_preso USING v_u;
            EXIT WHEN v_preso;
        END LOOP;
        CONTINUE WHEN v_preso;
        DELETE FROM usuarios WHERE id = v_u;
        v_removidos := v_removidos + 1;
    END LOOP;

    INSERT INTO gal_juntadas VALUES (v_juntadas, v_mantidas, v_removidos);
END $$;

-- Conferencia: quantas entradas repetidas foram juntadas, quantas ficaram
-- separadas por já terem seleção enviada, e quantos cadastros repetidos sairam de Clientes
SELECT juntadas AS entradas_juntadas, mantidas AS mantidas_por_seguranca, clientes_removidos AS cadastros_repetidos_removidos FROM gal_juntadas;
