// Messages, in en and el.
import { defineMessages } from "@shelter/sdk";

const messages = {
  en: {
    "k8s.cluster": "Cluster",
    "k8s.cpu": "CPU",
    "k8s.memory": "Memory",
    "k8s.pods": "Pods",
    "k8s.unhealthy": "Unhealthy",
    "k8s.nodes": "Nodes",
    "k8s.cpuByNamespace": "CPU by namespace",
    "k8s.memoryByNamespace": "Memory by namespace",
    "k8s.unhealthyPods": "Unhealthy pods",
    "k8s.allHealthy": "All pods healthy",
    "alerts.count": "{n} firing",
    "alerts.critical": "Critical",
    "alerts.info": "Info",
    "alerts.none": "No alerts",
    "alerts.warning": "Warning",
    "data.empty": "No data",
    "data.error": "Can't load right now",
    "data.loading": "Loading…",
    "entity.stale": "Last known",
    "entity.unavailable": "Unavailable",
    "time.days": "{n} d",
    "time.hours": "{n} h",
    "time.minutes": "{n} min",
  },
  el: {
    "k8s.cluster": "Cluster",
    "k8s.cpu": "CPU",
    "k8s.memory": "Μνήμη",
    "k8s.pods": "Pods",
    "k8s.unhealthy": "Με πρόβλημα",
    "k8s.nodes": "Κόμβοι",
    "k8s.cpuByNamespace": "CPU ανά namespace",
    "k8s.memoryByNamespace": "Μνήμη ανά namespace",
    "k8s.unhealthyPods": "Pods με πρόβλημα",
    "k8s.allHealthy": "Όλα τα pods είναι εντάξει",
    "alerts.count": "{n} ενεργές",
    "alerts.critical": "Κρίσιμο",
    "alerts.info": "Πληροφορία",
    "alerts.none": "Καμία ειδοποίηση",
    "alerts.warning": "Προειδοποίηση",
    "data.empty": "Δεν υπάρχουν δεδομένα",
    "data.error": "Δεν φορτώνει αυτή τη στιγμή",
    "data.loading": "Φόρτωση…",
    "entity.stale": "Τελευταία γνωστή",
    "entity.unavailable": "Μη διαθέσιμο",
    "time.days": "{n} ημ.",
    "time.hours": "{n} ώρ.",
    "time.minutes": "{n} λεπ.",
  },
};

export const useT = defineMessages(messages);
export type Translate = ReturnType<typeof useT>;
export type MessageKey = Parameters<Translate>[0];
