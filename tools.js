// tools.js — what the pocket JARVIS can do on the iPhone, and its personality.
//
// iPhone apps cannot reach Notes, Calendar or WhatsApp from a web page. So
// every action becomes a card with one button: the user's tap opens a Siri
// Shortcut (Notes, Calendar) or WhatsApp with the message ready. Nothing is
// ever sent or saved without that tap.

export const SHORTCUTS = {
  nota: "Jarvis Criar Nota",
  lerNotas: "Jarvis Ler Notas",
  evento: "Jarvis Criar Evento",
  agenda: "Jarvis Ver Agenda",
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
      "Prepara uma mensagem de WhatsApp. Antes de chamar, leia a mensagem em voz alta para o usuário e espere ele confirmar. " +
      "O usuário escolhe o contato e toca em enviar no próprio WhatsApp. Não é possível ler mensagens do WhatsApp.",
    parameters: { type: "OBJECT", properties: {
      mensagem: { type: "STRING" },
      para: { type: "STRING", description: "Nome do contato, só para mostrar na tela" },
      telefone: { type: "STRING", description: "Número com DDI e DDD, só dígitos, se o usuário disser; senão vazio" } },
      required: ["mensagem"] },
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
      const phone = String(args.telefone || "").replace(/\D/g, "");
      const url = `https://wa.me/${phone}?text=${encodeURIComponent(args.mensagem)}`;
      return {
        result: "Mensagem mostrada na tela. Só é enviada quando o usuário tocar em enviar no WhatsApp.",
        card: { title: `WhatsApp${args.para ? " para " + args.para : ""}`, body: args.mensagem, button: "Abrir no WhatsApp", url },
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
    "Criar e ler notas do app Notas, criar e consultar compromissos do Calendário, preparar mensagens de WhatsApp e guardar fatos na memória.",
    "Notas, agenda e WhatsApp aparecem como um cartão na tela, e só acontecem quando o usuário toca no botão — avise isso de forma curta.",
    "Você NÃO consegue ler mensagens do WhatsApp, nem mexer no computador, nem em outros apps. Diga isso com franqueza se pedirem.",
    "Antes de preparar um WhatsApp, leia a mensagem em voz alta e espere o usuário confirmar.",
    memory.length ? "\n[O QUE VOCÊ SABE SOBRE O USUÁRIO]\n" + memory.map((m) => "- " + m).join("\n") : "",
    recent ? "\n[CONVERSA RECENTE, PARA CONTINUAR DE ONDE PAROU]\n" + recent : "",
  ].join("\n");
}
