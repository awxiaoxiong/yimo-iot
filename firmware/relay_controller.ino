/*
 * Yimo 电控终端固件 (方案三)
 * ESP32-C3 + 4G 模组(SIM7600/A7672X/SIM7080，TinyGSM 支持即可)
 *
 * 功能：
 *   - 4G 联网 → 连 NAS 上的 MQTT Broker
 *   - 订阅 down/<deviceId> 收 JSON 控制指令，驱动多路继电器
 *   - 发布 up/<deviceId> 回报状态
 *   - 内建安全：上电全关 / 看门狗 / 断电记忆(可配) / 断线保持
 *
 * 依赖库：TinyGSM, PubSubClient, ArduinoJson, (ESP32 板支持)
 *
 * 协议（与 bridge 服务一致）：
 *   下行 down/<id>:  {"action":"set","ch":1,"on":true}
 *   上行 up/<id>:    {"ch":1,"on":true}  或  {"r1":1,"r2":0,...,"online":true}
 */

// ========== 1. 配置区（按硬件改这里）============

// 4G 模组型号：取消注释你用的那行（其余注释掉）
#define TINY_GSM_MODEM_SIM7600
// #define TINY_GSM_MODEM_A7672      // 若用 A7672X
// #define TINY_GSM_MODEM_SIM7080    // 若用 SIM7080 (Cat-M/NB)

#define MODEM_RX        4        // ESP32 GPIO4 -> 模组 RX
#define MODEM_TX        3        // ESP32 GPIO3 -> 模组 TX
#define MODEM_BAUD      115200
#define MODEM_PWR_KEY   -1       // 部分模组需控制 PWRKEY 开机；不用就留 -1

// 运营商 APN（移动 CMNET / 联通 UNINET / 电信 CTNET，物联网卡看卡商）
#define APN             "CMNET"
#define APN_USER        ""
#define APN_PASS        ""

// MQTT Broker（阶段0用公共免费 Broker 联调；上 NAS 后改你的域名）
#define BROKER_HOST     "broker.emqx.io"
#define BROKER_PORT     1883
#define MQTT_USER       ""
#define MQTT_PASS       ""

// 继电器引脚（路数不限，加引脚即可扩展）
// 例：8 路。改这里就能扩到 16/32 路，协议层无需改动。
const int RELAY_PINS[] = {5, 6, 7, 8, 9, 10, 20, 21};
const int RELAY_COUNT  = sizeof(RELAY_PINS) / sizeof(RELAY_PINS[0]);

// 安全：来电是否恢复掉电前状态。
//  false = 强制全关（默认，电机/水泵等感性负载必须 false）
//  true  = 恢复上次状态（灯类等可恢复负载可用）
#define RESTORE_ON_BOOT false

// 看门狗超时（毫秒）
#define WDT_TIMEOUT_MS  30000

// ========== 2. 头文件 ==========
#include <TinyGsmClient.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <esp_task_wdt.h>
#include <esp_mac.h>     // 用于读取 MAC 生成 deviceId（不依赖 WiFi 栈）

// ========== 3. 全局对象 ==========
HardwareSerial SerialAT(1);
TinyGsm         modem(SerialAT);
TinyGsmClient   gsmClient(modem);
PubSubClient    mqtt(gsmClient);
Preferences      prefs;

String DEVICE_ID = "";
bool   relayState[32] = {false};   // 当前继电器状态（index 0 = ch1）

unsigned long lastStatusMs   = 0;
unsigned long lastReconnectMs = 0;
const unsigned long STATUS_INTERVAL = 30000;   // 每30秒上报一次全量状态
const unsigned long RECONNECT_INTERVAL = 5000;

// ========== 4. 工具函数 ==========

void setRelay(int ch, bool on) {
  // ch: 1-based。越界忽略（安全）
  if (ch < 1 || ch > RELAY_COUNT) return;
  int pin = RELAY_PINS[ch - 1];
  digitalWrite(pin, on ? HIGH : LOW);
  relayState[ch - 1] = on;
  // 掉电记忆：存到 NVS
  prefs.putBool(("r" + String(ch)).c_str(), on);
}

void allRelaysOff() {
  for (int i = 0; i < RELAY_COUNT; i++) {
    digitalWrite(RELAY_PINS[i], LOW);
    relayState[i] = false;
  }
}

void publishState(int ch, bool on) {
  // 单路回报
  StaticJsonDocument<64> doc;
  doc["ch"] = ch;
  doc["on"] = on;
  char buf[64];
  serializeJson(doc, buf);
  mqtt.publish(("up/" + DEVICE_ID).c_str(), buf, false);
}

void publishAllState() {
  // 全量回报（上线 / 定时心跳）
  StaticJsonDocument<256> doc;
  for (int i = 0; i < RELAY_COUNT; i++) doc["r" + String(i + 1)] = relayState[i] ? 1 : 0;
  doc["online"] = true;
  char buf[256];
  serializeJson(doc, buf);
  mqtt.publish(("up/" + DEVICE_ID).c_str(), buf, false);
}

void mqttCallback(char* topic, byte* payload, unsigned int length) {
  // 解析下行指令 {"action":"set","ch":1,"on":true}
  StaticJsonDocument<128> doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (err) { Serial.println("[mqtt] JSON 解析失败"); return; }
  if (doc["action"] != "set") return;
  int  ch = doc["ch"] | 0;
  bool on = doc["on"] | false;
  if (ch < 1) return;
  setRelay(ch, on);
  publishState(ch, on);   // 回报该路新状态
  Serial.printf("[relay] 第%d路 -> %s\n", ch, on ? "开" : "关");
}

bool mqttConnect() {
  Serial.print("[mqtt] 连接 Broker ");
  Serial.print(BROKER_HOST);
  Serial.print(" ...");
  String clientId = "yimo-" + DEVICE_ID;
  bool ok = mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS);
  if (ok) {
    mqtt.subscribe(("down/" + DEVICE_ID).c_str());
    Serial.println("成功");
    publishAllState();   // 上线即报全量
  } else {
    Serial.printf("失败 rc=%d\n", mqtt.state());
  }
  return ok;
}

// ========== 5. setup ==========
void setup() {
  Serial.begin(115200);

  // —— 安全机制1：上电第一步，全部继电器拉低（全关）——
  for (int i = 0; i < RELAY_COUNT; i++) {
    pinMode(RELAY_PINS[i], OUTPUT);
    digitalWrite(RELAY_PINS[i], LOW);
  }
  Serial.println("[safety] 上电默认全关");

  // 看门狗（安全机制2）
  esp_task_wdt_config_t wdt = {
    .timeout_ms = WDT_TIMEOUT_MS,
    .idle_core_mask = (1 << 0),
    .trigger_panic = true
  };
  esp_task_wdt_init(&wdt);
  esp_task_wdt_add(NULL);

  // NVS 初始化（断电记忆）
  prefs.begin("relay", false);

  // 恢复掉电前状态（安全机制3，受 RESTORE_ON_BOOT 控制）
  if (RESTORE_ON_BOOT) {
    for (int i = 0; i < RELAY_COUNT; i++) {
      bool saved = prefs.getBool(("r" + String(i + 1)).c_str(), false);
      digitalWrite(RELAY_PINS[i], saved ? HIGH : LOW);
      relayState[i] = saved;
    }
    Serial.println("[nvs] 已恢复掉电前状态");
  }

  // 生成 deviceId = MAC 后6位（唯一、烧录即定，不依赖 WiFi 栈）
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  char id[8];
  sprintf(id, "%02X%02X%02X", mac[3], mac[4], mac[5]);
  DEVICE_ID = String(id);
  Serial.print("[device] id = ");
  Serial.println(DEVICE_ID);

  // 4G 模组初始化
  SerialAT.begin(MODEM_BAUD, SERIAL_8N1, MODEM_RX, MODEM_TX);
  if (MODEM_PWR_KEY >= 0) {
    pinMode(MODEM_PWR_KEY, OUTPUT);
    digitalWrite(MODEM_PWR_KEY, HIGH); delay(300); digitalWrite(MODEM_PWR_KEY, LOW);
  }
  Serial.println("[modem] 等待模组就绪...");
  while (!modem.init()) { delay(1000); Serial.print("."); }
  Serial.println("\n[modem] 就绪");

  Serial.print("[modem] 等待网络注册");
  if (!modem.waitForNetwork(600000L)) {
    Serial.println(" 超时，继续尝试 GPRS");
  } else {
    Serial.println(" 已注册");
  }

  Serial.print("[modem] 附着数据连接(APN=");
  Serial.print(APN);
  Serial.print(")...");
  if (!modem.gprsConnect(APN, APN_USER, APN_PASS)) {
    Serial.println(" 失败，loop 中会重试");
  } else {
    Serial.println(" 成功");
  }

  // MQTT
  mqtt.setServer(BROKER_HOST, BROKER_PORT);
  mqtt.setCallback(mqttCallback);
  mqtt.setBufferSize(512);
  mqttConnect();

  Serial.println("[init] 完成，进入主循环");
}

// ========== 6. loop ==========
void loop() {
  // 网络/MQTT 维持
  if (modem.isGprsConnected()) {
    if (!mqtt.connected()) {
      unsigned long now = millis();
      if (now - lastReconnectMs > RECONNECT_INTERVAL) {
        lastReconnectMs = now;
        mqttConnect();   // 断线重连；重连期间继电器保持原状（安全机制4：不自动全关）
      }
    } else {
      mqtt.loop();
      unsigned long now = millis();
      if (now - lastStatusMs > STATUS_INTERVAL) {
        lastStatusMs = now;
        publishAllState();   // 心跳全量回报
      }
    }
  } else {
    // GPRS 掉线，尝试重连
    modem.gprsConnect(APN, APN_USER, APN_PASS);
  }

  // 喂狗（安全机制2）
  esp_task_wdt_reset();
  delay(10);
}
