import { Ticket, WorkflowRule, WhatsAppTemplate, TicketActivity } from '../types/index.ts';
import { renderWhatsAppMessage, buildWhatsAppClickToChatUrl } from './whatsappService';

export interface WorkflowExecutionResult {
  ruleName: string;
  triggered: boolean;
  actionsExecuted: string[];
  updatedTicket?: Ticket;
  activityCreated?: TicketActivity;
}

function resolveTemplateBody(tpl: any): string {
  if (!tpl || typeof tpl !== 'object') return '';
  if (typeof tpl.messageBody === 'string' && tpl.messageBody.length > 0) return tpl.messageBody;
  if (typeof tpl.body === 'string' && tpl.body.length > 0) return tpl.body;
  if (tpl.payload && typeof tpl.payload === 'object' && typeof tpl.payload.messageBody === 'string') {
    return tpl.payload.messageBody;
  }
  return typeof tpl.messageBody === 'string' ? tpl.messageBody : (typeof tpl.body === 'string' ? tpl.body : '');
}

export function executeWorkflowsOnTicket(
  ticket: Ticket,
  trigger: WorkflowRule['trigger'],
  rules: WorkflowRule[],
  templates: WhatsAppTemplate[],
  performedBy: string,
  userRole: any
): { ticket: Ticket; logs: TicketActivity[]; executedRules: string[] } {
  const updated = { ...ticket };
  const logs: TicketActivity[] = [];
  const executedRules: string[] = [];

  const safeRules = Array.isArray(rules) ? rules : [];
  const safeTemplates = Array.isArray(templates) ? templates : [];
  const activeRules = safeRules.filter(r => r && r.enabled && r.trigger === trigger);

  for (const rule of activeRules) {
    // Check conditions
    let matches = true;
    const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
    for (const cond of conditions) {
      const fieldVal = (updated as any)[cond.field || ''];
      if (cond.operator === 'is_not_empty') {
        if (!fieldVal || String(fieldVal).trim() === '') matches = false;
      } else if (cond.operator === 'equals') {
        if (String(fieldVal) !== String(cond.value)) matches = false;
      } else if (cond.operator === 'not_equals') {
        if (String(fieldVal) === String(cond.value)) matches = false;
      } else if (cond.operator === 'contains') {
        if (!String(fieldVal ?? '').includes(String(cond.value ?? ''))) matches = false;
      }
    }

    if (!matches) continue;

    // Execute actions
    const actions = Array.isArray(rule.actions) ? rule.actions : [];
    for (const action of actions) {
      if (action.type === 'prepare_whatsapp') {
        const tpl =
          safeTemplates.find(t => t && t.id === action.templateId) ||
          safeTemplates.find(t => t && t.isDefault) ||
          safeTemplates[0];
        const tplBody = resolveTemplateBody(tpl);
        if (tpl && tplBody && typeof updated.customerPhone === 'string' && updated.customerPhone.trim()) {
          const { renderedText } = renderWhatsAppMessage(tplBody, updated);
          const { url } = buildWhatsAppClickToChatUrl(updated.customerPhone, renderedText);
          updated.waMessagePreview = renderedText;
          updated.waGeneratedUrl = url;
          if (updated.statusWhatsApp === 'not_prepared') {
            updated.statusWhatsApp = action.targetStatus || 'ready';
          }
        }
      } else if (action.type === 'update_wa_status' && action.targetStatus) {
        updated.statusWhatsApp = action.targetStatus;
      } else if (action.type === 'log_event') {
        logs.push({
          id: 'act_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
          ticketId: updated.id,
          woNumber: updated.woNumber,
          action: `Workflow Triggered: ${rule.name}`,
          description: `Rule "${rule.name}" triggered on event "${trigger}"`,
          performedBy,
          userRole,
          timestamp: new Date().toISOString()
        });
      }
    }

    rule.executionCount = (Number(rule.executionCount) || 0) + 1;
    rule.lastExecutedAt = new Date().toISOString();
    executedRules.push(rule.name);
  }

  return { ticket: updated, logs, executedRules };
}
