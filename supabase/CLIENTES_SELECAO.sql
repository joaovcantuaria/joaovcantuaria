-- ========================================
-- QUEM ENTRA NA SELECAO DE FOTOS VIRA CLIENTE
-- Execute INTEIRO no SQL Editor do Supabase (pode rodar mais de uma vez)
-- Requer o GALERIAS_SELECAO.sql ja aplicado.
-- ========================================

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS origem TEXT;
-- Na selecao a pessoa informa so nome e telefone
ALTER TABLE usuarios ALTER COLUMN email DROP NOT NULL;
ALTER TABLE usuarios ALTER COLUMN telefone DROP NOT NULL;
ALTER TABLE usuarios ALTER COLUMN empresa DROP NOT NULL;
-- Nem todo cliente tem login: a tabela exigia que o id existisse em auth.users.
-- Quem tem login continua com o mesmo id, e as regras de acesso nao mudam.
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_id_fkey;
ALTER TABLE usuarios ALTER COLUMN id SET DEFAULT gen_random_uuid();

-- So os digitos, sem o 55 do Brasil
CREATE OR REPLACE FUNCTION public.gal_so_fone(p TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
    SELECT regexp_replace(regexp_replace(COALESCE(p, ''), '\D', '', 'g'), '^55(\d{10,11})$', '\1');
$$;

-- Primeiro nome, sem acento e em minusculas
CREATE OR REPLACE FUNCTION public.gal_primeiro_nome(p TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
    SELECT split_part(translate(lower(trim(COALESCE(p, ''))), 'áàâãäéêëíïóôõöúüç', 'aaaaaeeeiioooouuc'), ' ', 1);
$$;

-- Acha o cliente pelo telefone e primeiro nome, ou cria. Nunca altera um
-- cadastro que ja existe: quem digita os dados e um visitante.
CREATE OR REPLACE FUNCTION public.gal_cadastrar(p_nome TEXT, p_fone TEXT, p_album TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    v_id UUID;
    v_fone TEXT := gal_so_fone(p_fone);
BEGIN
    -- Dois acessos ao mesmo tempo nao criam o cliente duas vezes
    PERFORM pg_advisory_xact_lock(hashtext('gal_cadastrar' || v_fone));
    SELECT id INTO v_id FROM usuarios
    WHERE v_fone <> '' AND gal_so_fone(telefone) = v_fone AND gal_primeiro_nome(nome_completo) = gal_primeiro_nome(p_nome)
    ORDER BY (email IS NULL), id LIMIT 1;
    IF v_id IS NULL THEN
        v_id := gen_random_uuid();
        INSERT INTO usuarios (id, nome_completo, telefone, origem)
        VALUES (v_id, trim(p_nome), v_fone, 'Seleção de fotos: ' || p_album);
    END IF;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.gal_ao_entrar()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    BEGIN
        NEW.usuario_id := gal_cadastrar(NEW.nome, NEW.telefone, (SELECT titulo FROM gal_albuns WHERE id = NEW.album_id));
    EXCEPTION WHEN OTHERS THEN
        -- O cadastro nunca pode impedir a pessoa de ver as fotos
        RAISE WARNING 'gal_ao_entrar: %', SQLERRM;
    END;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.gal_so_fone(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_primeiro_nome(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_cadastrar(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gal_ao_entrar() FROM PUBLIC, anon, authenticated;

-- Liga a selecao ao cliente. So na primeira vez, cadastra quem ja tinha
-- entrado (rodar de novo nao traz de volta clientes que voce excluiu).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = 'gal_clientes' AND column_name = 'usuario_id') THEN
        ALTER TABLE gal_clientes ADD COLUMN usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL;
        CREATE INDEX idx_gal_clientes_usuario ON gal_clientes(usuario_id);
        UPDATE gal_clientes c SET usuario_id = gal_cadastrar(c.nome, c.telefone, a.titulo)
        FROM gal_albuns a WHERE a.id = c.album_id;
    END IF;
END $$;

DROP TRIGGER IF EXISTS trg_gal_ao_entrar ON gal_clientes;
CREATE TRIGGER trg_gal_ao_entrar BEFORE INSERT ON gal_clientes
    FOR EACH ROW EXECUTE FUNCTION public.gal_ao_entrar();

-- Conferencia: os dois numeros devem ser iguais (a menos que voce ja tenha
-- excluido alguem da aba Clientes)
SELECT count(*) AS pessoas_nas_selecoes, count(usuario_id) AS cadastradas_em_clientes FROM gal_clientes;
