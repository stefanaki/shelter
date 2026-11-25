import { defineMessages } from "@shelter/sdk";

const messages = {
  en: {
    "camera.on": "On · {n} watching",
    "camera.off": "Off until someone watches",
    "camera.photo": "Take a photo",
    "camera.photoTaken": "Photo, {time}",
    "camera.save": "Save",
    "camera.private":
      "Nothing is recorded: the camera is on only while someone watches.",
  },
  el: {
    "camera.on": "Ανοιχτή · {n} βλέπουν",
    "camera.off": "Κλειστή μέχρι να τη δει κάποιος",
    "camera.photo": "Φωτογραφία",
    "camera.photoTaken": "Φωτογραφία, {time}",
    "camera.save": "Αποθήκευση",
    "camera.private":
      "Τίποτα δεν καταγράφεται: η κάμερα ανοίγει μόνο όσο τη βλέπει κάποιος.",
  },
};

export const useT = defineMessages(messages);
