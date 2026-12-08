import type { StepAction } from "../../globalTypes/parser_сonfig";
import type { ElementContext } from "../../globalTypes/messages";
import { waitForElement } from "./dom";

const triggerHover = (element: HTMLElement): void => {
  const mouseOverEvent = new MouseEvent('mouseover', {
    bubbles: true,
    cancelable: true,
    view: window
  });
  const mouseEnterEvent = new MouseEvent('mouseenter', {
    bubbles: true,
    cancelable: true,
    view: window
  });

  element.dispatchEvent(mouseOverEvent);
  element.dispatchEvent(mouseEnterEvent);
}

const triggerClick = (element: HTMLElement): void => {
  element.click();
}

export const handleAction = async (payload: StepAction, context?: ElementContext) => {
  if (payload.params.action === 'navigate') {
    const url = payload.params.url?.trim();
    if (!url) {
      throw new Error('Не указан URL для перехода.');
    }
    window.location.assign(url);
    return { status: 'success' as const };
  }

  const { action, selector, source } = payload.params;
  const element = await waitForElement<HTMLElement>(selector, source, context);

  switch (action) {
    case 'click':
      triggerClick(element);
      return { status: 'success' as const };

    case 'hover':
      triggerHover(element);
      return { status: 'success' as const };

    default:
      throw new Error(`Неизвестный тип действия: ${action}`);
  }
}