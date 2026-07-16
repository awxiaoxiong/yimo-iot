Component({
  properties: {
    icon: { type: String, required: true },
    value: { type: [Number, String], value: 0 },
    unit: { type: String, value: '' },
    label: { type: String, value: '' },
    type: { type: String, value: 'default' },
    percent: { type: [Number, String], value: 0 },
  },
});