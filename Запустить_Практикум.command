#!/bin/bash
clear
echo "Яндекс Практикум: запуск"
echo ""
echo "Chrome должен быть открыт на вкладке Практикума."
echo ""

cd "$(dirname "$0")"
node launch.js

echo ""
echo "Работа завершена."
read -p "Нажмите Enter для закрытия окна..."
