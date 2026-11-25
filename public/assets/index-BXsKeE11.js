/* Старый бандл после обновления сайта: возвращаем на свежую версию. */
location.replace('/?v=' + Date.now() + location.hash);
