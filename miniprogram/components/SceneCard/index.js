Component({
  properties: {
    id: { type: String, required: true },
    name: { type: String, value: '' },
    icon: { type: String, value: '🎬' },
    actionCount: { type: Number, value: 0 },
  },

  methods: {
    onTap() {
      this.triggerEvent('tap', { id: this.properties.id });
    },
  },
});