package main

import "github.com/gin-gonic/gin"

func main() {
	r := gin.Default()
	api := r.Group("/api")
	api.GET("/orders", listOrders)
	api.POST("/orders", createOrder)
	v1 := api.Group("/v1")
	v1.PUT("/orders/:id", updateOrder)
	r.GET("/health", healthCheck)
}

func listOrders(c *gin.Context) {}

func createOrder(c *gin.Context) {}

func updateOrder(c *gin.Context) {}

func healthCheck(c *gin.Context) {}
