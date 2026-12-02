# Usamos una imagen oficial de Node.js ligera
FROM node:20-alpine

# Establecemos el directorio de trabajo dentro del contenedor
WORKDIR /app

# Copiamos primero los archivos de dependencias para aprovechar la caché de Docker
COPY package*.json ./

# Instalamos solo dependencias de producción
RUN npm ci --omit=dev

# Copiamos el resto del código del servidor
COPY . .

# Exponemos el puerto que usa Express
EXPOSE 3001

# Comando para iniciar la aplicación
CMD ["npm", "start"]