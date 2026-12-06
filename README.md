# Sistema de Férias

Controle de férias por setor, com três perfis de acesso:

| Perfil | O que pode fazer |
|---|---|
| **RH (Administrador)** | Vê e gerencia as férias de **todos**. Cadastra setores e usuários de qualquer perfil (define quem é líder de cada setor). |
| **Líder de setor** | Vê as férias de **todo o seu setor**, lança/edita/exclui as férias dos **funcionários** do setor e **cadastra/edita funcionários** do próprio setor (não exclui; pode marcar como inativo). |
| **Funcionário** | Vê **somente as próprias** férias e o próprio saldo. |

Todos veem a aba **Regras de férias** (resumo da CLT) e o **Calendário** (dentro do que podem ver).

### Data de admissão e saldo

Cada funcionário tem a **data de admissão**. A partir dela o sistema calcula, por período aquisitivo de 12 meses:
direito (30 dias), dias lançados, saldo, **prazo para tirar** e se o prazo **venceu** (CLT: pagamento em dobro).
Os dias lançados são descontados do período mais antigo. Ao lançar férias, aparecem **alertas** (não bloqueiam):
início na sexta/sábado, aviso com menos de 30 dias, menos de 12 meses de casa e dias acima do saldo.

Todas as regras são verificadas no **servidor** (não dá para burlar pelo navegador).

## Tecnologias

- **Node.js** + **Express** (servidor e API)
- **SQLite** nativo do Node (`node:sqlite`) — o banco fica em `data/ferias.db`, sem instalar nada extra
- HTML + CSS + JavaScript puro no front-end (pasta `public/`)
- Senhas guardadas com hash (`bcryptjs`) e login por sessão (`express-session`)

## Como rodar

1. Instale o **Node.js 22.13 ou mais novo** (recomendado: versão LTS em https://nodejs.org).
   Depois de instalar, **feche e abra o VS Code** de novo para ele enxergar o Node.
2. No VS Code, abra o terminal (**Ctrl + '**) e instale as dependências:
   ```
   npm install
   ```
3. Inicie o sistema:
   ```
   npm run dev
   ```
   (o `dev` reinicia sozinho quando você salva um arquivo; use `npm start` para rodar normal)
4. Abra http://localhost:3000 no navegador.

Também dá para rodar com **F5** (configuração em `.vscode/launch.json`), com depuração e breakpoints.

## Usuários de teste

Criados automaticamente na primeira execução:

| Login | Senha | Perfil | Setor |
|---|---|---|---|
| `rh` | `admin123` | RH (Administrador) | — |
| `marcos` | `123456` | Líder | TI |
| `ana` | `123456` | Funcionário | TI |
| `bruno` | `123456` | Funcionário | TI |
| `paula` | `123456` | Líder | Financeiro |
| `carla` | `123456` | Funcionário | Financeiro |

> **Antes de usar de verdade:** apague o arquivo `data/ferias.db`, troque esses usuários em `src/db.js`
> (ou cadastre os reais pela tela do RH e exclua os de teste) e troque a senha do RH em "Minha conta".

## Regras de férias

- Cada período deve ter entre **5 e 30 dias** (ajustável em `src/routes/ferias.js`, constantes `DIAS_MINIMO` e `DIAS_MAXIMO`).
- O sistema **não deixa lançar períodos sobrepostos** para a mesma pessoa.
- Status calculado pela data de hoje: **Agendada**, **Em andamento** ou **Concluída**.
- Cada usuário pertence a um único setor; um setor pode ter mais de um líder.
- As férias do próprio líder são lançadas pelo RH.

## Estrutura

```
├── public/              # Telas (front-end)
│   ├── index.html
│   ├── style.css
│   └── app.js
├── src/
│   ├── server.js        # Inicia o servidor Express
│   ├── db.js            # Banco SQLite: tabelas e dados de exemplo
│   ├── auth.js          # Login e verificação de perfil
│   └── routes/
│       ├── auth.js      # /api/login, /api/logout, /api/me, /api/minha-senha
│       ├── ferias.js    # /api/ferias
│       ├── usuarios.js  # /api/usuarios
│       └── setores.js   # /api/setores
└── data/ferias.db       # Banco (criado ao rodar; não vai para o git)
```

## Para colocar em produção (próximos passos)

- Definir a variável de ambiente `SESSION_SECRET` com um valor longo e aleatório.
- Rodar atrás de HTTPS.
- Limitar tentativas de login (ex.: pacote `express-rate-limit`).
- Fazer backup periódico do arquivo `data/ferias.db`.
