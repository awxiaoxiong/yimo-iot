Component({
  data: {
    selected: 0,
    list: [
      {
        pagePath: "/pages/index/index",
        text: "首页",
        icon: "🏠",
        iconActive: "🏠"
      },
      {
        pagePath: "/pages/devices/devices",
        text: "设备",
        icon: "📱",
        iconActive: "📱"
      },
      {
        pagePath: "/pages/rules/rules",
        text: "规则",
        icon: "⏰",
        iconActive: "⏰"
      },
      {
        pagePath: "/pages/settings/settings",
        text: "设置",
        icon: "⚙️",
        iconActive: "⚙️"
      }
    ]
  },

  methods: {
    switchTab(e) {
      const data = e.currentTarget.dataset;
      const url = data.path;
      
      wx.switchTab({ url });
      
      this.setData({
        selected: data.index
      });
    }
  }
});
