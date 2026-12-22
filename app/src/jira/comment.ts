/**
 * The one comment the app posts, as Atlassian Document Format. It goes to the account owner inside
 * Jira; nothing is ever sent to a customer. If the mention cannot be rendered, the same sentence is
 * posted as plain text rather than nothing at all.
 */
import { addComment } from './api';
import type { Actor } from './api';

function doc(content: unknown[]): unknown {
  return { type: 'doc', version: 1, content };
}

function paragraph(content: unknown[]): unknown {
  return { type: 'paragraph', content };
}

export function riskCommentDocument(args: { mentionAccountId: string; text: string; footer: string }): unknown {
  return doc([
    paragraph([
      { type: 'mention', attrs: { id: args.mentionAccountId, text: '' } },
      { type: 'text', text: ` ${args.text}` },
    ]),
    paragraph([{ type: 'text', text: args.footer, marks: [{ type: 'em' }] }]),
  ]);
}

export function plainCommentDocument(args: { text: string; footer: string }): unknown {
  return doc([paragraph([{ type: 'text', text: args.text }]), paragraph([{ type: 'text', text: args.footer, marks: [{ type: 'em' }] }])]);
}

/** Posts the comment and returns its id, so Reset can remove it again. */
export async function postRiskComment(
  as: Actor,
  workItemKey: string,
  args: { mentionAccountId: string; text: string; footer: string },
): Promise<string> {
  try {
    const created = await addComment(as, workItemKey, riskCommentDocument(args));
    return created.id;
  } catch (error) {
    console.warn(
      `Mention comment on ${workItemKey} failed, posting plain text instead: ${error instanceof Error ? error.message : String(error)}`,
    );
    const created = await addComment(as, workItemKey, plainCommentDocument(args));
    return created.id;
  }
}
