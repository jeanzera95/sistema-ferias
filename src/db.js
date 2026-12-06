// Banco de dados SQLite usando o módulo nativo do Node (node:sqlite).
// O arquivo fica em data/ferias.db e é criado automaticamente.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const bcrypt = require('bcryptjs');

const pastaDados = path.join(__dirname, '..', 'data');
fs.mkdirSync(pastaDados, { recursive: true });

const db = new DatabaseSync(path.join(pastaDados, 'ferias.db'));
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS setores (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS usuarios (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    nome       TEXT NOT NULL,
    login      TEXT NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL,
    perfil     TEXT NOT NULL CHECK (perfil IN ('admin', 'lider', 'funcionario')),
    setor_id   INTEGER REFERENCES setores(id),
    ativo      INTEGER NOT NULL DEFAULT 1,
    data_admissao TEXT
  );

  CREATE TABLE IF NOT EXISTS ferias (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    data_inicio TEXT NOT NULL,
    data_fim    TEXT NOT NULL,
    observacao  TEXT,
    lancado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    criado_em   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_ferias_usuario ON ferias(usuario_id);
  CREATE INDEX IF NOT EXISTS idx_usuarios_setor ON usuarios(setor_id);
`);

// Datas de admissão dos usuários de exemplo.
const ADMISSOES_EXEMPLO = {
  rh: '2018-02-01',
  marcos: '2019-05-13',
  ana: '2022-03-10',
  bruno: '2024-08-01',
  paula: '2020-01-06',
  carla: '2025-06-02',
};

// Atualização de bancos criados antes de existir a data de admissão.
function migrarBanco() {
  const colunas = db.prepare('PRAGMA table_info(usuarios)').all().map((c) => c.name);
  if (colunas.includes('data_admissao')) return;
  db.exec('ALTER TABLE usuarios ADD COLUMN data_admissao TEXT');
  const atualizar = db.prepare('UPDATE usuarios SET data_admissao = ? WHERE login = ? AND data_admissao IS NULL');
  for (const [login, data] of Object.entries(ADMISSOES_EXEMPLO)) atualizar.run(data, login);
  console.log('Banco atualizado: coluna data_admissao adicionada.');
}

// Dados iniciais de exemplo (só na primeira execução, com o banco vazio).
// As senhas de teste estão no README. Troque-as antes de usar de verdade.
function popularDadosIniciais() {
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM usuarios').get();
  if (total > 0) return;

  const novoSetor = db.prepare('INSERT INTO setores (nome) VALUES (?)');
  const ti = Number(novoSetor.run('TI').lastInsertRowid);
  const financeiro = Number(novoSetor.run('Financeiro').lastInsertRowid);

  const novoUsuario = db.prepare(
    'INSERT INTO usuarios (nome, login, senha_hash, perfil, setor_id, data_admissao) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const hash = (senha) => bcrypt.hashSync(senha, 10);
  const adm = ADMISSOES_EXEMPLO;

  novoUsuario.run('RH Administrador', 'rh', hash('admin123'), 'admin', null, adm.rh);
  novoUsuario.run('Marcos (Líder TI)', 'marcos', hash('123456'), 'lider', ti, adm.marcos);
  novoUsuario.run('Ana Souza', 'ana', hash('123456'), 'funcionario', ti, adm.ana);
  novoUsuario.run('Bruno Lima', 'bruno', hash('123456'), 'funcionario', ti, adm.bruno);
  novoUsuario.run('Paula (Líder Financeiro)', 'paula', hash('123456'), 'lider', financeiro, adm.paula);
  novoUsuario.run('Carla Dias', 'carla', hash('123456'), 'funcionario', financeiro, adm.carla);

  console.log('Banco criado com dados de exemplo (veja os logins no README.md).');
}

migrarBanco();
popularDadosIniciais();

module.exports = db;
