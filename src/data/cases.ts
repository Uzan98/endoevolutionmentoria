// Meus casos: casos clínicos de demonstração (gravados pelo seed, sem imagens).
// Textos de exemplo: o cliente deve revisar antes de apresentar.

export interface SeedCase {
  studentId: string;
  title: string;
  tooth?: string;
  description: string;
  status: "aberto" | "concluido";
  hoursAgo: number; // quando o caso foi enviado
  messages: { senderId: string; hoursAgo: number; body: string }[];
}

export const seedCases: SeedCase[] = [
  {
    studentId: "u-camila",
    title: "Lesão periapical persistente após tratamento",
    tooth: "46",
    status: "aberto",
    hoursAgo: 30,
    description:
      "Paciente de 42 anos, assintomática. Tratamento endodôntico feito há 3 anos em outro consultório. Na radiografia de rotina aparece lesão periapical na raiz mesial, maior que na radiografia de 2023.\n\nObturação curta na mesial (uns 3 mm aquém) e boa na distal. Coroa provisória com infiltração.\n\nDúvida: vale tentar o retratamento ou já indicar a cirurgia parendodôntica?",
    messages: [
      {
        senderId: "u-mentor",
        hoursAgo: 28,
        body:
          "Oi, Camila! Com obturação curta e provisória infiltrada, a primeira escolha é o retratamento: a causa provável está dentro do canal (biofilme na porção não obturada e microinfiltração coronária). A cirurgia fica para se a lesão não regredir.\n\nAntes de começar, peça uma tomografia com campo reduzido: quero ver se há um MM (mesial médio) não tratado e a relação da lesão com o canal mandibular.\n\nNo retratamento: remova a guta com ultrassom e solvente só no terço cervical, irrigue com hipoclorito ativado e faça medicação intracanal com hidróxido de cálcio por 15 dias.",
      },
      {
        senderId: "u-camila",
        hoursAgo: 27,
        body: "Perfeito, vou pedir a tomografia e te mando assim que chegar. Obrigada!",
      },
      {
        senderId: "u-mentor",
        hoursAgo: 26.5,
        body: "Combinado. Quando chegar, poste os cortes sagitais da raiz mesial aqui no caso.",
      },
    ],
  },
  {
    studentId: "u-rafael",
    title: "Canal calcificado após trauma, sem sintomas",
    tooth: "11",
    status: "aberto",
    hoursAgo: 4,
    description:
      "Paciente de 19 anos, trauma (subluxação) aos 12. Coroa levemente amarelada, sem dor, teste de frio negativo e percussão normal. Na radiografia, canal quase todo calcificado e sem lesão periapical.\n\nO paciente quer clarear o dente. Devo fazer o tratamento endodôntico antes ou só acompanhar?",
    messages: [],
  },
  {
    studentId: "u-juliana",
    title: "Perfuração de furca durante o acesso",
    tooth: "36",
    status: "concluido",
    hoursAgo: 120,
    description:
      "Durante o acesso em um 36 com câmara atresiada, perfurei o assoalho na região de furca (cerca de 1 mm). Sangramento controlado com soro e algodão. Ainda não localizei todos os canais.\n\nComo selar a perfuração e em que momento?",
    messages: [
      {
        senderId: "u-mentor",
        hoursAgo: 118,
        body:
          "Juliana, perfuração pequena e recente tem bom prognóstico se você selar logo. Controle o sangramento com hipoclorito, seque e sele com MTA (ou biocerâmico reparador) na mesma sessão. Antes, proteja as entradas dos canais que já localizou para o material não obstruir.\n\nDepois de 24 h, confirme a presa e siga com o tratamento.",
      },
      {
        senderId: "u-juliana",
        hoursAgo: 96,
        body: "Selei com MTA, deu tudo certo. Terminei o tratamento hoje e a radiografia final ficou ótima. Obrigada pela orientação!",
      },
      {
        senderId: "u-mentor",
        hoursAgo: 95,
        body: "Ótimo trabalho! Faça o controle radiográfico com 6 meses e 1 ano. Vou marcar o caso como concluído.",
      },
    ],
  },
];
