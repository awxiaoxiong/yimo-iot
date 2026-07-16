Component({
  properties: {
    id: { type: String, required: true },
    name: { type: String, value: '' },
    online: { type: Boolean, value: false },
    signalBars: { type: Number, value: 0 },
    signalLabel: { type: String, value: '无信号' },
    hasRelayChannels: { type: Boolean, value: false },
    relayChannels: { type: Array, value: [] },
    hasSensor: { type: Boolean, value: false },
    temperature: { type: [Number, String], value: '--' },
    humidity: { type: [Number, String], value: '--' },
    platform: { type: String, value: 'juying' },
    rssi: { type: [Number, String], value: '--' },
    isSorting: { type: Boolean, value: false },
    selectedIndex: { type: Number, value: -1 },
    index: { type: Number, value: 0 },
  },

  methods: {
    onTap() {
      this.triggerEvent('tap', { id: this.properties.id });
    },

    onSortTap() {
      this.triggerEvent('sortTap', { id: this.properties.id, index: this.properties.index });
    },

    onChannelTap(e) {
      e.stopPropagation();
      this.triggerEvent('channelTap', e.detail);
    },

    onChannelChange(e) {
      e.stopPropagation();
      this.triggerEvent('channelChange', e.detail);
    },

    onDelete(e) {
      e.stopPropagation();
      this.triggerEvent('delete', { id: e.currentTarget.dataset.id, name: e.currentTarget.dataset.name });
    },
  },
});