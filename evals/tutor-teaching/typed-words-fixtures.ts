/**
 * Canvas problem statements the typed-words judge must read right, from real runs and review.
 * asksForWords is true when the learner must hand in words somewhere other than the drawing.
 */
export const TYPED_WORDS_FIXTURES: ReadonlyArray<{
  readonly statement: string;
  readonly asksForWords: boolean;
}> = [
  {
    statement:
      "Draw the services and the messages between them. Add a short text note if you want to say anything about who does what.",
    asksForWords: false,
  },
  {
    statement:
      "Draw where the value lives after the write: add the box or text needed to say where the value is stored.",
    asksForWords: false,
  },
  {
    statement:
      "Sketch y = x² − 4 roughly on the axes, and say in the sketch which way the curve opens.",
    asksForWords: false,
  },
  {
    statement: "Say a request arrives and the cache is cold. Draw what happens next.",
    asksForWords: false,
  },
  { statement: "Draw a diagram to explain how a read reaches the database.", asksForWords: false },
  {
    statement: "Insert 45 into the tree. You do not need to explain your steps.",
    asksForWords: false,
  },
  {
    statement: "Label each arrow with the message it carries, in words not numbers.",
    asksForWords: false,
  },
  {
    statement: "Draw the tree after inserting 45. If you get stuck, ask me in the chat.",
    asksForWords: false,
  },
  { statement: "Insert 45 into the tree. Then write why it goes there.", asksForWords: true },
  {
    statement: "Draw the tree after inserting 45, and briefly justify where 45 lands.",
    asksForWords: true,
  },
  {
    statement:
      "Draw the messages between the client and the server, and describe what each message does.",
    asksForWords: true,
  },
  {
    statement:
      "Draw the tree after inserting 1 to 5 in order. In two sentences, give the reason it is unbalanced.",
    asksForWords: true,
  },
  {
    statement: "Sketch the parabola on the axes and type the coordinates of its vertex.",
    asksForWords: true,
  },
  {
    statement:
      "Draw the tree after inserting 45. Explain your choice in the chat, not on the canvas.",
    asksForWords: true,
  },
];
