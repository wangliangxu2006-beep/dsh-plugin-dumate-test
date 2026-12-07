package demo;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/orders")
public class OrderController {

    @GetMapping("/list")
    public String list() {
        return "ok";
    }

    @PostMapping("/{id}/cancel")
    public String cancel(@PathVariable Long id) {
        return "ok";
    }

    @PutMapping("/{id}")
    public String update(@PathVariable Long id) {
        return "ok";
    }

    @RequestMapping(value = {"/tags", "/labels"}, method = RequestMethod.GET)
    public String labels() {
        return "ok";
    }

    @RequestMapping(method = RequestMethod.DELETE)
    public String removeAll() {
        return "ok";
    }
}
