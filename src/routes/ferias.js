// Férias — regras de acesso:
//  - RH (admin): vê e gerencia as férias de todos.
//  - Líder: vê as férias do seu setor e lança/edita/exclui as dos funcionários do setor.
//  - Funcionário: vê somente as próprias férias.
const router = require('express').Router();
const db = require('../db');
const { exigirLogin, exigirPerfil } = require('../auth');

// Limites por período (regra da CLT: nenhum período menor que 5 dias, máx. 30 dias).
// Ajuste aqui se a política da sua empresa for diferente.
const DIAS_MINIMO = 5;
const DIAS_MAXIMO = 30;

// Faixa de datas aceita (a mesma do calendário na tela).
const DATA_MINIMA = '2020-01-01';
const DATA_MAXIMA = '2050-12-31';

const SELECT_FERIAS = `
  SELECT f.id, f.usuario_id, u.nome AS funcionario, u.setor_id, s.nome AS setor,
         f.data_inicio, f.data_fim, f.observacao,
         CAST(julianday(f.data_fim) - julianday(f.data_inicio) + 1 AS INTEGER) AS dias,
         l.nome AS lancado_por, f.criado_em
  FROM ferias f
  JOIN usuarios u      ON u.id = f.usuario_id
  LEFT JOIN setores s  ON s.id = u.setor_id
  LEFT JOIN usuarios l ON l.id = f.lancado_por`;

const ORDEM = 'ORDER BY f.data_inicio DESC';

router.use(exigirLogin);

router.get('/', (req, res) => {
  const u = req.usuario;
  let lista;
  if (u.perfil === 'admin') {
    lista = db.prepare(`${SELECT_FERIAS} ${ORDEM}`).all();
  } else if (u.perfil === 'lider') {
    lista = db.prepare(`${SELECT_FERIAS} WHERE u.setor_id = ? ${ORDEM}`).all(u.setor_id);
  } else {
    lista = db.prepare(`${SELECT_FERIAS} WHERE f.usuario_id = ? ${ORDEM}`).all(u.id);
  }
  res.json(lista);
});

// Quem pode lançar/alterar férias para "alvo" (o funcionário que vai sair de férias).
function podeGerenciar(logado, alvo) {
  if (logado.perfil === 'admin') return true;
  if (logado.perfil === 'lider') {
    return logado.setor_id != null && alvo.setor_id === logado.setor_id && alvo.perfil === 'funcionario';
  }
  return false;
}

function buscarUsuario(id) {
  return db.prepare('SELECT id, perfil, setor_id, ativo FROM usuarios WHERE id = ?').get(Number(id));
}

function dataValida(texto) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const d = new Date(texto + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === texto;
}

function validar(body, idIgnorado = null) {
  const dados = {
    usuario_id: Number(body?.usuario_id),
    data_inicio: String(body?.data_inicio ?? ''),
    data_fim: String(body?.data_fim ?? ''),
    observacao: String(body?.observacao ?? '').trim() || null,
  };
  if (!dados.usuario_id) return { erro: 'Selecione o funcionário.' };
  if (!dataValida(dados.data_inicio) || !dataValida(dados.data_fim)) return { erro: 'Datas inválidas.' };
  if (dados.data_inicio < DATA_MINIMA || dados.data_fim > DATA_MAXIMA) {
    return { erro: `As datas precisam estar entre ${DATA_MINIMA.slice(0, 4)} e ${DATA_MAXIMA.slice(0, 4)}.` };
  }
  if (dados.data_fim < dados.data_inicio) return { erro: 'A data final não pode ser antes da data inicial.' };

  const dias = Math.round((Date.parse(dados.data_fim) - Date.parse(dados.data_inicio)) / 86400000) + 1;
  if (dias < DIAS_MINIMO) return { erro: `O período precisa ter pelo menos ${DIAS_MINIMO} dias.` };
  if (dias > DIAS_MAXIMO) return { erro: `O período não pode passar de ${DIAS_MAXIMO} dias.` };

  const conflito = db
    .prepare(
      `SELECT data_inicio, data_fim FROM ferias
       WHERE usuario_id = ? AND data_inicio <= ? AND data_fim >= ? AND id IS NOT ?`
    )
    .get(dados.usuario_id, dados.data_fim, dados.data_inicio, idIgnorado);
  if (conflito) {
    const br = (iso) => iso.split('-').reverse().join('/');
    return { erro: `Este período conflita com férias já lançadas (${br(conflito.data_inicio)} a ${br(conflito.data_fim)}).` };
  }
  return { dados };
}

router.post('/', exigirPerfil('admin', 'lider'), (req, res) => {
  const alvo = buscarUsuario(req.body?.usuario_id);
  if (!alvo || !alvo.ativo) return res.status(404).json({ erro: 'Funcionário não encontrado.' });
  if (!podeGerenciar(req.usuario, alvo)) {
    return res.status(403).json({ erro: 'Você só pode lançar férias para funcionários do seu setor.' });
  }
  const { erro, dados } = validar(req.body);
  if (erro) return res.status(400).json({ erro });

  const r = db
    .prepare('INSERT INTO ferias (usuario_id, data_inicio, data_fim, observacao, lancado_por) VALUES (?, ?, ?, ?, ?)')
    .run(dados.usuario_id, dados.data_inicio, dados.data_fim, dados.observacao, req.usuario.id);
  res.status(201).json(db.prepare(`${SELECT_FERIAS} WHERE f.id = ?`).get(Number(r.lastInsertRowid)));
});

router.put('/:id', exigirPerfil('admin', 'lider'), (req, res) => {
  const id = Number(req.params.id);
  const atual = db.prepare('SELECT usuario_id FROM ferias WHERE id = ?').get(id);
  if (!atual) return res.status(404).json({ erro: 'Férias não encontradas.' });

  const donoAtual = buscarUsuario(atual.usuario_id);
  const novoDono = buscarUsuario(req.body?.usuario_id);
  if (!novoDono) return res.status(404).json({ erro: 'Funcionário não encontrado.' });
  if (!podeGerenciar(req.usuario, donoAtual) || !podeGerenciar(req.usuario, novoDono)) {
    return res.status(403).json({ erro: 'Você não tem permissão para alterar estas férias.' });
  }
  const { erro, dados } = validar(req.body, id);
  if (erro) return res.status(400).json({ erro });

  db.prepare('UPDATE ferias SET usuario_id = ?, data_inicio = ?, data_fim = ?, observacao = ? WHERE id = ?').run(
    dados.usuario_id, dados.data_inicio, dados.data_fim, dados.observacao, id
  );
  res.json(db.prepare(`${SELECT_FERIAS} WHERE f.id = ?`).get(id));
});

router.delete('/:id', exigirPerfil('admin', 'lider'), (req, res) => {
  const id = Number(req.params.id);
  const atual = db.prepare('SELECT usuario_id FROM ferias WHERE id = ?').get(id);
  if (!atual) return res.status(404).json({ erro: 'Férias não encontradas.' });
  if (!podeGerenciar(req.usuario, buscarUsuario(atual.usuario_id))) {
    return res.status(403).json({ erro: 'Você não tem permissão para excluir estas férias.' });
  }
  db.prepare('DELETE FROM ferias WHERE id = ?').run(id);
  res.status(204).end();
});

module.exports = router;
