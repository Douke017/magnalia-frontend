import { Directive, signal } from '@angular/core';

@Directive({
  selector: '[appDockTabs]',
  host: {
    '(window:resize)': 'resize()',
    '[attr.aria-orientation]': 'vertical() ? "vertical" : "horizontal"',
  },
})
export class DockTabsDirective {
  readonly vertical = signal(window.innerWidth >= 1024);
  resize() {
    this.vertical.set(window.innerWidth >= 1024);
  }
}
