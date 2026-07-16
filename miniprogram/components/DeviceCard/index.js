Component({
  properties: {
    id: { type: String, required: true },
    name: { type: String, value: '' },
    icon: { type: String, value: '⚡' },
    iconColor: { type: String, value: '#1989fa' },
    isOn: { type: Boolean, value: false },
    num: { type: [Number, String], value: 1 },
    deviceName: { type: String, value: '' },
    showSwitch: { type: Boolean, value: true },
    disabled: { type: Boolean, value: false },
    badge: { type: String, value: '' },
  },

  methods: {
    onTap() {
      if (this.properties.disabled) return;
      this.triggerEvent('tap', { id: this.properties.id, isOn: this.properties.isOn });
    },

    onSwitchChange(e) {
      this.triggerEvent('change', { id: this.properties.id, value: e.detail.value });
    },

    onSwitchTap(e) {
      e.stopPropagation();
    },
  },
});