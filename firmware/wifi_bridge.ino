/*
 * WiFi 兜底子板固件（ESP-01S / ESP8266）
 * 作用：插在 Air780E 的 UART 插座上，当 4G 掉线时提供家庭 WiFi 链路兜底。
 * 本质：串口(JSON) ↔ MQTT 透传桥。
 *
 * 接线（与 Air780E 直连，均 3.3V）：
 *   ESP-01S TX  → Air780E RX
 *   ESP-01S RX  → Air780E TX
 *   ESP-01S VCC → 3.3V
 *   ESP-01S GND → GND
 *
 * 串口协议（115200, 行尾 \n）：
 *   Air780E → ESP:  {"c":"wifi","s":"SSID","p":"PASS"}        配网
 *                    {"c":"broker","h":"host","port":1883,"u":"","p":""}  Broker 信息
 *                    {"c":"sub","t":"topic"}                   订阅
 *                    {"c":"pub","t":"topic","p":"payload","q":0,"r":0}  发布
 *                    {"c":"connect"}                          触发连接
 *   ESP → Air780E:  {"c":"present"}                           上电宣告在位
 *                    {"c":"stat","online":true/false}         连接状态变化
 *                    {"c":"msg","t":"topic","p":"payload"}    收到的 MQTT 消息
 *
 * 依赖库：PubSubClient、ArduinoJson（Library Manager 安装）
 */

#include <ESP8266WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>

// ===== 默认配置（可由 Air780E 通过串口覆盖）=====
const char* DEFAULT_SSID  = "YOUR_HOME_WIFI";
const char* DEFAULT_PASS  = "YOUR_WIFI_PASS";
const char* DEFAULT_BROKER = "你的NAS域名或IP";
const int   DEFAULT_PORT  = 1883;

WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);

String brokerHost = DEFAULT_BROKER;
int    brokerPort = DEFAULT_PORT;
String brokerUser = "";
String brokerPass = "";
unsigned long lastWifiAttempt = 0;
bool   forceReconnect = false;

// ---------- 串口输出 ----------
void uartSend(const String& s) { Serial.println(s); }

// ---------- MQTT 收到消息 → 回串口 ----------
void mqttCallback(char* topic, byte* payload, unsigned int len) {
  String p = "";
  for (unsigned int i = 0; i < len; i++) p += (char)payload[i];
  DynamicJsonDocument d(256);
  d["c"] = "msg";
  d["t"] = topic;
  d["p"] = p;
  String out;
  serializeJson(d, out);
  uartSend(out);
}

// ---------- 连接状态变化 → 回串口 ----------
void reportStat(bool online) {
  DynamicJsonDocument d(128);
  d["c"] = "stat";
  d["online"] = online;
  String out;
  serializeJson(d, out);
  uartSend(out);
}

void ensureWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  unsigned long now = millis();
  if (now - lastWifiAttempt < 5000) return;   // 限频重连
  lastWifiAttempt = now;
  WiFi.begin(DEFAULT_SSID, DEFAULT_PASS);
}

void ensureMqtt() {
  if (!mqtt.connected()) {
    String cid = "esp-bridge-" + WiFi.macAddress().substring(9);
    if (mqtt.connect(cid.c_str(), brokerUser.c_str(), brokerPass.c_str())) {
      reportStat(true);
    }
    return;
  }
  mqtt.loop();
}

// ---------- 解析串口行 ----------
void handleLine(const String& line) {
  DynamicJsonDocument d(256);
  if (deserializeJson(d, line)) return;
  String c = d["c"] | "";
  if (c == "wifi") {
    WiFi.begin(d["s"] | DEFAULT_SSID, d["p"] | DEFAULT_PASS);
    lastWifiAttempt = 0;
  } else if (c == "broker") {
    brokerHost = (d["h"] | DEFAULT_BROKER).as<String>();
    brokerPort = d["port"] | DEFAULT_PORT;
    brokerUser = d["u"] | "";
    brokerPass = d["p"] | "";
    mqtt.setServer(brokerHost.c_str(), brokerPort);
    forceReconnect = true;
  } else if (c == "sub") {
    mqtt.subscribe((d["t"] | "").as<String>().c_str());
  } else if (c == "pub") {
    mqtt.publish((d["t"] | "").as<String>().c_str(),
                 (d["p"] | "").as<String>().c_str(),
                 d["q"] | 0, d["r"] | 0);
  } else if (c == "connect") {
    forceReconnect = true;
  }
}

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  mqtt.setCallback(mqttCallback);
  mqtt.setServer(brokerHost.c_str(), brokerPort);
  // 上电宣告在位
  DynamicJsonDocument d(64);
  d["c"] = "present";
  String out;
  serializeJson(d, out);
  uartSend(out);
}

void loop() {
  ensureWifi();
  if (WiFi.status() == WL_CONNECTED) {
    bool wasConnected = mqtt.connected();
    if (!wasConnected || forceReconnect) {
      forceReconnect = false;
      ensureMqtt();
    } else {
      mqtt.loop();
    }
    if (wasConnected && !mqtt.connected()) reportStat(false);  // 掉线通知
  }

  // 读串口
  while (Serial.available()) {
    String line = Serial.readStringUntil('\n');
    line.trim();
    if (line.length()) handleLine(line);
  }
  delay(10);
}
