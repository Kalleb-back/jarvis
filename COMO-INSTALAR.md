# Jarvis de bolso — como colocar no iPhone

O app roda no próprio iPhone e conversa direto com o Gemini. Não precisa do PC
ligado nem de servidor pago. Só precisa ficar hospedado em algum lugar da
internet — aqui, no GitHub Pages, que é grátis.

> ⚠️ Envie para o GitHub **só os arquivos desta pasta `jarvis-bolso`**.
> Nunca envie a pasta inteira do Jarvis do PC: ela tem a sua chave do Gemini
> em `config/api_keys.json`.

## 1. Publicar (uma vez, pelo PC)

1. Crie uma conta grátis em **github.com** (se ainda não tiver).
2. Clique em **+** → **New repository**. Nome: `jarvis`. Marque **Public**. Clique em **Create repository**.
3. Na página do repositório, clique em **uploading an existing file**.
4. Arraste **todos os arquivos desta pasta** (`index.html`, `app.js`, `audio.js`,
   `session.js`, `sphere.js`, `tools.js`, `worklet.js`, `manifest.webmanifest`
   e os 3 `icon-*.png`) e clique em **Commit changes**.
5. Vá em **Settings** → **Pages**. Em *Branch*, escolha **main** e **/ (root)** e clique em **Save**.
6. Espere 1 ou 2 minutos. O endereço aparece no topo dessa página, algo como
   `https://SEU-USUARIO.github.io/jarvis/`.

## 2. Instalar no iPhone

1. Abra esse endereço no **Safari** (tem que ser o Safari).
2. Toque em **Compartilhar** (o quadrado com a seta) → **Adicionar à Tela de Início** → **Adicionar**.
3. Abra o Jarvis pelo ícone novo.
4. Toque na **engrenagem**, cole a sua **chave do Gemini** (pegue em
   aistudio.google.com → *Get API key*), escreva seu nome e toque em **Salvar**.
5. Toque em **Acordar o Jarvis** e permita o microfone.

## 3. Notas e Agenda

Dentro do app: engrenagem → **Configurar Notas e Agenda**. Lá estão os 4 Atalhos
da Siri que você cria uma vez no app Atalhos.

## Dicas

- **Interromper:** toque na esfera enquanto ele fala.
- **De fone?** Ligue "Estou de fone" nas configurações para poder interromper falando.
- **Ele parou de responder depois de sair do app?** Volte e toque na esfera: ele reconecta e continua a conversa.
- **Atualizar o app:** envie os arquivos novos para o mesmo repositório; no iPhone, feche e abra o app.
