export const MESSAGE_KINDS = ['info', 'warning', 'promotion'] as const;

export type MessageKind = (typeof MESSAGE_KINDS)[number];
