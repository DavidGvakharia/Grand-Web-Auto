const blocked = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F3']);

export class Input {
  constructor(surface) {
    this.held = new Set();
    this.pressed = new Set();
    this.touch = new Map();
    this.drag = null;
    this.lookX = 0;
    this.lookY = 0;
    window.addEventListener('keydown', (event) => {
      if ((event.target instanceof HTMLButtonElement && ['Space', 'Enter'].includes(event.code)) ||
          event.metaKey || event.ctrlKey || event.altKey) return;
      if (blocked.has(event.code)) event.preventDefault();
      if (!event.repeat) this.pressed.add(event.code);
      this.held.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.held.delete(event.code));
    window.addEventListener('blur', () => this.clear());
    surface.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.drag !== null) return;
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.drag?.id) return;
      this.lookX += event.clientX - this.drag.x;
      this.lookY += event.clientY - this.drag.y;
      this.drag.x = event.clientX;
      this.drag.y = event.clientY;
    });
    surface.addEventListener('lostpointercapture', (event) => {
      if (this.drag?.id === event.pointerId) this.drag = null;
    });
    for (const button of document.querySelectorAll('[data-input]')) {
      const key = button.dataset.input;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.touch.set(event.pointerId, key);
        this.pressed.add(key);
      });
      button.addEventListener('lostpointercapture', (event) => this.touch.delete(event.pointerId));
    }
  }

  clear() {
    this.held.clear();
    this.pressed.clear();
    this.touch.clear();
    this.lookX = this.lookY = 0;
  }

  isDown(...keys) {
    if (keys.some((key) => this.held.has(key))) return true;
    for (const key of this.touch.values()) {
      if (keys.includes(key)) return true;
    }
    return false;
  }

  action(key) {
    return this.pressed.delete(key);
  }

  read() {
    return {
      forward: this.isDown('KeyW', 'ArrowUp'),
      back: this.isDown('KeyS', 'ArrowDown'),
      steer: Number(this.isDown('KeyD', 'ArrowRight')) - Number(this.isDown('KeyA', 'ArrowLeft')),
      run: this.isDown('ShiftLeft', 'ShiftRight'),
      handbrake: this.isDown('Space'),
      jump: this.action('Space'),
    };
  }

  look() {
    const x = this.lookX;
    const y = this.lookY;
    this.lookX = this.lookY = 0;
    return { x, y };
  }
}
