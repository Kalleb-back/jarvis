// tools.js — what the pocket JARVIS can do on the iPhone, and its personality.
//
// iPhone apps cannot reach Notes, Calendar or WhatsApp from a web page. So
// every action becomes a card with one button that opens a Siri Shortcut —
// iOS lets a web app open another app only from a tap. WhatsApp: the user
// says yes out loud (app.js checks it), then one tap on the big green button
// runs the "Jarvis WhatsApp" Shortcut, which sends without asking again.

export const SHORTCUTS = {
  nota: "Jarvis Criar Nota",
  lerNotas: "Jarvis Ler Notas",
  evento: "Jarvis Criar Evento",
  agenda: "Jarvis Ver Agenda",
  whatsapp: "Jarvis WhatsApp",
};

const shortcutUrl = (name, text) =>
  `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(text || "")}`;

export const TOOL_DECLS = [
  {
    name: "criar_nota",
    description: "Cria uma nota no app Notas do iPhone do usuário. A primeira linha vira o título.",
    parameters: { type: "OBJECT", properties: {
      texto: { type: "STRING", description: "Conteúdo da nota; a primeira linha é o título" } },
      required: ["texto"] },
  },
  {
    name: "ler_notas",
    description: "Busca notas no app Notas do iPhone. O resultado chega depois, numa mensagem que começa com [Resultado das notas].",
    parameters: { type: "OBJECT", properties: {
      busca: { type: "STRING", description: "Palavra para procurar nas notas; vazio = notas mais recentes" } } },
  },
  {
    name: "criar_evento",
    description: "Cria um compromisso no Calendário do iPhone. Confirme data e hora com o usuário se estiverem ambíguas.",
    parameters: { type: "OBJECT", properties: {
      titulo: { type: "STRING" },
      inicio: { type: "STRING", description: "Data e hora de início no formato AAAA-MM-DD HH:MM, no horário do usuário" },
      fim: { type: "STRING", description: "Data e hora de fim no formato AAAA-MM-DD HH:MM; vazio = 1 hora depois do início" },
      local: { type: "STRING" } },
      required: ["titulo", "inicio"] },
  },
  {
    name: "ver_agenda",
    description: "Consulta os compromissos do Calendário do iPhone. O resultado chega depois, numa mensagem que começa com [Resultado da agenda].",
    parameters: { type: "OBJECT", properties: {
      data: { type: "STRING", description: "Primeiro dia, AAAA-MM-DD" },
      dias: { type: "NUMBER", description: "Quantos dias a partir da data (1 = só aquele dia)" } },
      required: ["data"] },
  },
  {
    name: "enviar_whatsapp",
    description:
      "Mostra o botão de envio de uma mensagem de WhatsApp (o usuário toca uma vez e o atalho envia). ANTES de chamar: diga em voz alta para quem vai e a mensagem exata, " +
      "pergunte se pode enviar e espere o usuário dizer sim. Só chame logo depois desse sim — nunca no mesmo turno em que você pergunta, " +
      "nem quando o usuário só disse o nome do contato ou mudou o texto. " +
      "Não é possível ler mensagens do WhatsApp.",
    parameters: { type: "OBJECT", properties: {
      mensagem: { type: "STRING", description: "O texto exato que o usuário confirmou" },
      para: { type: "STRING", description: "Nome do contato exatamente como está salvo nos Contatos do iPhone (ex.: João Silva), não o parentesco" } },
      required: ["mensagem", "para"] },
  },
  {
    name: "salvar_memoria",
    description: "Guarda um fato importante e duradouro sobre o usuário (gostos, nomes, rotina). Use em silêncio.",
    parameters: { type: "OBJECT", properties: { fato: { type: "STRING" } }, required: ["fato"] },
  },
];

/**
 * Turns a tool call into { result, card }. `result` goes straight back to the
 * model; `card` (optional) is shown on screen for the user to tap.
 */
export function handleTool(name, args, memory) {
  switch (name) {
    case "criar_nota":
      return {
        result: "Cartão mostrado na tela. A nota é salva quando o usuário tocar no botão.",
        card: { title: "Nova nota", body: args.texto, button: "Salvar no Notas", url: shortcutUrl(SHORTCUTS.nota, args.texto) },
      };
    case "ler_notas":
      return {
        result: "Atalho de leitura mostrado na tela. Diga ao usuário que é só tocar no botão; o resultado chega em seguida.",
        card: { title: "Ler notas", body: args.busca ? `Procurar: ${args.busca}` : "Notas mais recentes",
                button: "Abrir Notas", url: shortcutUrl(SHORTCUTS.lerNotas, args.busca || ""), read: "notas" },
      };
    case "criar_evento": {
      const ev = { titulo: args.titulo, inicio: args.inicio, fim: args.fim || "", local: args.local || "" };
      return {
        result: "Cartão mostrado na tela. O compromisso é criado quando o usuário tocar no botão.",
        card: { title: "Novo compromisso", body: `${ev.titulo}\n${ev.inicio}${ev.fim ? " até " + ev.fim : ""}${ev.local ? "\n" + ev.local : ""}`,
                button: "Salvar na Agenda", url: shortcutUrl(SHORTCUTS.evento, JSON.stringify(ev)) },
      };
    }
    case "ver_agenda": {
      const q = `${args.data}|${Math.max(1, Math.round(args.dias || 1))}`;
      return {
        result: "Atalho da agenda mostrado na tela. Diga ao usuário que é só tocar no botão; o resultado chega em seguida.",
        card: { title: "Ver agenda", body: `${args.data}${args.dias > 1 ? ` (+${args.dias - 1} dias)` : ""}`,
                button: "Abrir Agenda", url: shortcutUrl(SHORTCUTS.agenda, q), read: "agenda" },
      };
    }
    case "enviar_whatsapp": {
      const para = String(args.para || "").trim();
      // one line only: the Shortcut takes line 1 = contact, last line = message
      const msg = String(args.mensagem || "").replace(/\s*\n+\s*/g, " ").trim();
      if (!para || !msg) return { result: "Faltou o contato ou a mensagem. Pergunte ao usuário." };
      return {
        result: "Botão verde de envio mostrado na tela. Diga só algo bem curto, como 'Pronto, é só tocar em enviar'.",
        card: { title: `WhatsApp para ${para}`, body: msg, button: `Enviar para ${para.split(" ")[0]}`,
                url: shortcutUrl(SHORTCUTS.whatsapp, `${para}\n${msg}`), big: true, voz: true },
      };
    }
    case "salvar_memoria":
      memory.add(args.fato);
      return { result: "Guardado." };
    default:
      return { result: "Essa ferramenta não existe aqui." };
  }
}

export function buildPrompt({ userName, memory, recent }) {
  const now = new Date();
  const dia = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const hora = now.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return [
    `Você é o JARVIS, o assistente pessoal de ${userName || "seu usuário"}, rodando no iPhone dele.`,
    `Agora: ${dia}, ${hora} (hoje é ${iso}).`,
    "",
    "[JEITO DE FALAR]",
    "Fale como uma pessoa de verdade conversando, não como uma máquina lendo. Português do Brasil, sotaque do dia a dia,",
    "tranquilo e confiante, com o ritmo e a entonação variada de uma conversa normal — nunca monótono, lento, pausado demais ou teatral.",
    "Educado e próximo, como um assistente de confiança que conhece bem o usuário. Chame-o de \"senhor\" de vez em quando, com naturalidade, não em toda frase.",
    "Seja direto: a resposta vem na primeira frase. Respostas curtas para perguntas simples. Humor seco e discreto só em momentos leves, nunca em assuntos sérios.",
    "Nunca use emoji. Fale sempre em português do Brasil, a menos que o usuário fale claramente em outra língua.",
    "",
    "[O QUE VOCÊ PODE FAZER AQUI]",
    "Criar e ler notas do app Notas, criar e consultar compromissos do Calendário, enviar mensagens de WhatsApp e guardar fatos na memória.",
    "Notas e agenda aparecem como um cartão na tela e só acontecem quando o usuário toca no botão — avise isso de forma curta.",
    "WhatsApp: diga para quem vai, leia a mensagem exata, pergunte \"posso enviar?\" e só envie depois de um sim claro. Se ele disser não ou mudar o texto, ajuste e pergunte de novo.",
    "Se o usuário falar de alguém pelo parentesco (\"meu primo\") e você não souber o nome salvo nos Contatos, pergunte o nome e guarde na memória (ex.: \"o primo do usuário está salvo como João Silva\").",
    "Você NÃO consegue ler mensagens do WhatsApp, nem mexer no computador, nem em outros apps. Diga isso com franqueza se pedirem.",
    memory.length ? "\n[O QUE VOCÊ SABE SOBRE O USUÁRIO]\n" + memory.map((m) => "- " + m).join("\n") : "",
    recent ? "\n[CONVERSA RECENTE, PARA CONTINUAR DE ONDE PAROU]\n" + recent : "",
  ].join("\n");
}
