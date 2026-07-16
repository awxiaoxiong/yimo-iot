Component({
  data: {
    selected: 0,
    list: [
      {
        pagePath: "/pages/index/index",
        text: "首页",
        icon: "🏠",
        badge: false
      },
      {
        pagePath: "/pages/devices/devices",
        text: "我的设备",
        icon: "📱",
        badge: false
      },
      {
        pagePath: "/pages/rules/rules",
        text: "智能联动",
        icon: "⏰",
        badge: false
      },
      {
        pagePath: "/pages/settings/settings",
        text: "个人中心",
        icon: "⚙️",
        badge: false
      }
    ]
  },

  methods: {
    switchTab(e) {
      const data = e.currentTarget.dataset;
      wx.switchTab({ url: data.path });
      this.setData({ selected: data.index });
    }
  }
});
